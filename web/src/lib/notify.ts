import { randomBytes } from "node:crypto";
import type postgres from "postgres";
import { increment } from "./analytics";
import { sql } from "./db";
import { hashToken, rateLimited } from "./data";
import { PUBLIC_ORIGIN } from "./site";
import { matchEmail } from "./email-template";

/**
 * Match emails, of three kinds:
 * - "someone said you're their twin, come and answer" (runNotify);
 * - "someone you said yes to said yes back" (runNotify too): whoever answers first would otherwise
 *   never hear that the contact unlocked. Only for a yes they haven't been back to see;
 * - "we found your perfect twin": a two-way twin (each card describes the other) that neither has
 *   answered yet, so no yes will ever trigger the first kind (runPerfect).
 * Only people who asked for them get them (or, once, people added from an email they left as their
 * contact). Both kinds share the limits below.
 *
 * - Sent only when someone new has said yes since the last email, and at most one a day per person
 *   (MIN_GAP_HOURS), so three yeses in a day are one email.
 * - At most max_sends per person in total (3 for opt-ins, 1 for the one-off).
 * - Nobody confirms an address when they type it in, so an address that isn't confirmed gets one email
 *   at most, from all its cards together (notify_addresses). That email says so, and opening its sign-in
 *   button confirms the address (confirmFromEmailLink). After that the limits above apply as usual.
 * - Nothing about the other person is in the email: just how many are waiting and a button.
 * - The button carries a fresh sign-in token (the sessions table), so it opens the matches on any
 *   device. It works for EMAIL_SIGNIN_TTL_DAYS: an email can be forwarded or sit in an inbox for years.
 * - The stop link has a token of its own (stop_tokens), which can only turn emails off. It also goes in
 *   the List-Unsubscribe header, which mail providers read, so it must never sign anyone in.
 */

export const MIN_GAP_HOURS = 20;
/** How long a match email's sign-in button works. Opening it gives the browser a session that doesn't expire. */
export const EMAIL_SIGNIN_TTL_DAYS = 7;
export const OPT_IN_MAX_SENDS = 3;
// Sends per run, so one run stays well inside the function time limit at the sender's rate limit.
export const RUN_LIMIT = 50;
// Cards one network can turn match emails on for, or give a new address, per day. Every email comes out
// of one daily cap for the whole site, so one network mustn't be able to line up most of it.
export const NOTIFY_OPTIN_LIMIT = 3;
const OPTIN_WINDOW_SEC = 86_400;

type Db = postgres.Sql | postgres.TransactionSql;

/** Turns match emails on (or changes the address) for a card, or off with null. */
export async function saveNotifyEmail(db: Db, userId: string, email: string | null, campaign: string) {
  if (email == null) {
    // News emails go to this address too (lib/policy.ts), so they stop with it.
    await db`UPDATE consents SET withdrawn_at = now() WHERE user_id = ${userId} AND kind = 'news' AND withdrawn_at IS NULL`;
    const removed = await db`DELETE FROM notify_emails WHERE user_id = ${userId} RETURNING 1`;
    if (removed.length) await increment(db, "notify_stopped", campaign);
    return;
  }
  // Ticking the box makes it an opt-in even if the one-off added the address first. Counters stay,
  // so changing the address doesn't reset the cap.
  const [row] = await db<{ inserted: boolean }[]>`
    INSERT INTO notify_emails (user_id, email, source, max_sends)
    VALUES (${userId}, ${email}, 'opt_in', ${OPT_IN_MAX_SENDS})
    ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, source = 'opt_in', max_sends = EXCLUDED.max_sends
    RETURNING (xmax = 0) AS inserted`;
  if (row.inserted) await increment(db, "notify_optin", campaign);
}

/**
 * Whether saving `email` for this card goes over its network's daily limit (NOTIFY_OPTIN_LIMIT), counting
 * this try. Only a new or changed address counts; saving the same one again doesn't. `network` is the
 * hashed ipBucket. Pass the save's transaction, so a save that rolls back gives the count back.
 */
export async function optInLimited(db: Db, userId: string, email: string, network: string) {
  const [same] = await db`
    SELECT 1 FROM notify_emails WHERE user_id = ${userId} AND address_hash(email) = address_hash(${email})`;
  if (same) return false;
  return rateLimited(db, `notify:${network}`, NOTIFY_OPTIN_LIMIT, OPTIN_WINDOW_SEC);
}

export async function getNotify(userId: string) {
  const [row] = await sql<{ email: string; source: "opt_in" | "contact_once"; news: boolean }[]>`
    SELECT n.email, n.source,
      EXISTS (SELECT 1 FROM consents c WHERE c.user_id = n.user_id AND c.kind = 'news' AND c.withdrawn_at IS NULL) AS news
    FROM notify_emails n WHERE n.user_id = ${userId}`;
  return row ?? null;
}

export type OutgoingEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** one-click unsubscribe (RFC 8058) */
  unsubscribeUrl: string;
};
export type Sender = (email: OutgoingEmail) => Promise<void>;

/**
 * Thrown by a Sender when the email service refuses the address itself (Resend's 422 on `to`). Trying
 * again won't help: such a claim isn't given back to be retried every run, the card's match emails
 * just stop (see giveUp).
 */
export class RejectedAddress extends Error {}

type Claimed = {
  user_id: string;
  email: string;
  source: "opt_in" | "contact_once";
  prev_sent_at: Date | null;
  /** address_hash(email) */
  hash: string;
  /** false: this is the address's one email before it's confirmed */
  confirmed: boolean;
};

/**
 * What notify_emails row `n` hasn't been emailed about: yeses since its last email that still wait on
 * it, and yeses back since then that it hasn't seen.
 */
const newYeses = () => {
  const since = sql`AND c.created_at > coalesce(n.last_sent_at, '-infinity')`;
  return sql`${waitingOn(sql`n.user_id`, since)} UNION ALL ${yesBacks(sql`n.user_id`, since)}`;
};

/** Row `n` is due a yes email: a new yes since its last email, and under its caps. */
const dueNow = () => sql`
  n.sent_count < n.max_sends
  AND (n.last_sent_at IS NULL OR n.last_sent_at < now() - make_interval(hours => ${MIN_GAP_HOURS}))
  AND EXISTS (${newYeses()})`;

/** `n`'s address may be emailed: it's confirmed, or hasn't had its one email. Needs notify_addresses `a`. */
const addressOpen = () => sql`(a.confirmed_at IS NOT NULL OR a.first_sent_at IS NULL)`;
const joinAddress = () => sql`LEFT JOIN notify_addresses a ON a.address_hash = address_hash(n.email)`;

/**
 * A CTE body for the claims below: marks the one email of each unconfirmed address in `rows` (a CTE
 * with hash and confirmed), and returns the hashes it marked. An address already marked, by another
 * card or a run at the same moment, isn't returned, so its row isn't claimed.
 */
const markFirst = (rows: postgres.PendingQuery<postgres.Row[]>) => sql`
  INSERT INTO notify_addresses (address_hash, first_sent_at)
  SELECT hash, now() FROM ${rows} WHERE NOT confirmed
  ON CONFLICT (address_hash) DO UPDATE SET first_sent_at = EXCLUDED.first_sent_at
    WHERE notify_addresses.first_sent_at IS NULL AND notify_addresses.confirmed_at IS NULL
  RETURNING address_hash`;

/**
 * Sends the match emails that are due, up to `limit`. Each one is claimed before it's sent (so two
 * runs at once never send the same email twice) and given back if the send fails.
 */
export async function runNotify(send: Sender, limit: number) {
  const result = { sent: 0, failed: 0 };
  if (limit <= 0) return result;

  // Claims, in one statement, people with a new yes since their last email. A yes counts while it
  // still waits on them: they haven't answered it (yes or cousin) or hidden that person.
  // An unconfirmed address gets one email from all its cards together: only its first card in line is
  // a candidate, and the address is marked in the same statement, so neither a second card nor a run at
  // the same moment can send it another. Addresses that can't be emailed are left out before the LIMIT,
  // so they never take a place in the run or use up the daily cap.
  // Order: whoever has waited longest first, by their oldest unemailed yes. First come, first served:
  // a card made now joins the back of the line instead of going ahead of people already waiting (which
  // the old never-emailed-first order let every new card do).
  const claimed = await sql<Claimed[]>`
    WITH eligible AS (
      SELECT n.user_id, address_hash(n.email) AS hash, a.confirmed_at IS NOT NULL AS confirmed,
        (SELECT min(w.created_at) FROM (${newYeses()}) w) AS waiting_since
      FROM notify_emails n ${joinAddress()}
      WHERE ${dueNow()} AND ${addressOpen()}
    ),
    ranked AS (
      SELECT *, row_number() OVER (PARTITION BY hash ORDER BY waiting_since, user_id) AS nth FROM eligible
    ),
    due AS (
      SELECT n.user_id, n.last_sent_at AS prev_sent_at, r.hash, r.confirmed
      FROM ranked r JOIN notify_emails n ON n.user_id = r.user_id
      WHERE (r.confirmed OR r.nth = 1) AND ${dueNow()}
      ORDER BY r.waiting_since, n.user_id
      LIMIT ${limit}
      FOR UPDATE OF n SKIP LOCKED
    ),
    marked AS (${markFirst(sql`due`)})
    UPDATE notify_emails n SET sent_count = n.sent_count + 1, last_sent_at = now()
    FROM due
    WHERE n.user_id = due.user_id AND (due.confirmed OR due.hash IN (SELECT address_hash FROM marked))
    RETURNING n.user_id, n.email, n.source, due.prev_sent_at, due.hash, due.confirmed`;

  for (const c of claimed) {
    const links = newEmailLinks();
    try {
      const [info] = await sql<{ campaign: string; policy: 1 | 2; twins: number; cousins: number; backs: number; backTwins: number }[]>`
        SELECT u.campaign, u.policy,
          (SELECT count(*)::int FROM (${waitingOn(sql`u.id`, sql`AND c.kind = 'twin'`)}) w) AS twins,
          (SELECT count(*)::int FROM (${waitingOn(sql`u.id`, sql`AND c.kind = 'cousin'`)}) w) AS cousins,
          (SELECT count(*)::int FROM (${yesBacks(sql`u.id`, sql``)}) w) AS backs,
          (SELECT count(*)::int FROM (${yesBacks(sql`u.id`, sql`AND c.kind = 'twin' AND r.kind = 'twin'`)}) w) AS "backTwins"
        FROM users u WHERE u.id = ${c.user_id}`;
      if (!info) {
        // The card was deleted since the claim, and its row with it. Nothing went out.
        await unmarkFirst(c);
        continue;
      }
      await saveEmailLinks(c, links);
      const unsubscribeUrl = `${PUBLIC_ORIGIN}/u/${links.stop}`;
      await send({
        to: c.email,
        unsubscribeUrl,
        ...matchEmail({
          twins: info.twins,
          cousins: info.cousins,
          backs: info.backs,
          backTwins: info.backTwins,
          once: c.source === "contact_once",
          perfect: false,
          unconfirmed: !c.confirmed,
          signInUrl: `${PUBLIC_ORIGIN}/r/${links.signIn}`,
          stopUrl: unsubscribeUrl,
          policy: info.policy,
        }),
      });
      result.sent++;
      await increment(sql, "notify_email_sent", info.campaign).catch(() => {});
    } catch (err) {
      console.error("match email failed", err);
      result.failed++;
      await (err instanceof RejectedAddress ? giveUp(c, links) : giveBack(c, links));
    }
  }
  return result;
}

export type PerfectPair = { a: string; b: string; met: boolean; twoWay: boolean };

/**
 * "We found your perfect twin": for each two-way perfect pair (from findPerfectPairs) that hasn't met,
 * emails each side that hasn't said yes yet and hasn't been told about this twin before. Runs before
 * runNotify, so it goes first within the daily cap. Returns what it sent, like runNotify.
 */
export async function runPerfect(send: Sender, limit: number, pairs: PerfectPair[]) {
  const result = { sent: 0, failed: 0 };
  if (limit <= 0) return result;
  const sides = pairs
    .filter((p) => p.twoWay && !p.met)
    .flatMap((p) => [
      { u: p.a, o: p.b },
      { u: p.b, o: p.a },
    ]);
  if (sides.length === 0) return result;

  // Who of them can be emailed now: has match emails to an address that may be emailed, hasn't said
  // yes to this twin (the yes email covers that), and hasn't been told about them yet. One twin per
  // person per email.
  const due = await sql<{ user_id: string; other_id: string }[]>`
    SELECT DISTINCT ON (s.u) s.u AS user_id, s.o AS other_id
    FROM jsonb_to_recordset(${sql.json(sides)}) AS s(u uuid, o uuid)
    JOIN notify_emails n ON n.user_id = s.u
    ${joinAddress()}
    WHERE n.sent_count < n.max_sends
      AND (n.last_sent_at IS NULL OR n.last_sent_at < now() - make_interval(hours => ${MIN_GAP_HOURS}))
      AND ${addressOpen()}
      AND NOT EXISTS (SELECT 1 FROM confirmations c WHERE c.from_user = s.u AND c.to_user = s.o)
      AND NOT EXISTS (SELECT 1 FROM perfect_notified pn WHERE pn.user_id = s.u AND pn.other_id = s.o)
    ORDER BY s.u
    LIMIT ${limit}`;

  for (const d of due) {
    // Claimed one at a time: a run at the same moment waits on the row lock, then sees last_sent_at
    // moved and skips them. An unconfirmed address is marked in the same statement, as in runNotify.
    const [c] = await sql<Claimed[]>`
      WITH prev AS (
        SELECT n.user_id, n.last_sent_at, address_hash(n.email) AS hash, a.confirmed_at IS NOT NULL AS confirmed
        FROM notify_emails n ${joinAddress()}
        WHERE n.user_id = ${d.user_id} AND n.sent_count < n.max_sends
          AND (n.last_sent_at IS NULL OR n.last_sent_at < now() - make_interval(hours => ${MIN_GAP_HOURS}))
        FOR UPDATE OF n
      ),
      marked AS (${markFirst(sql`prev`)})
      UPDATE notify_emails n SET sent_count = n.sent_count + 1, last_sent_at = now()
      FROM prev
      WHERE n.user_id = prev.user_id AND (prev.confirmed OR EXISTS (SELECT 1 FROM marked))
      RETURNING n.user_id, n.email, n.source, prev.last_sent_at AS prev_sent_at, prev.hash, prev.confirmed`;
    if (!c) continue;
    const links = newEmailLinks();
    try {
      const [info] = await sql<{ campaign: string; policy: 1 | 2 }[]>`SELECT campaign, policy FROM users WHERE id = ${c.user_id}`;
      if (!info) {
        await unmarkFirst(c);
        continue;
      }
      await saveEmailLinks(c, links);
      const unsubscribeUrl = `${PUBLIC_ORIGIN}/u/${links.stop}`;
      await send({
        to: c.email,
        unsubscribeUrl,
        ...matchEmail({
          twins: 1,
          cousins: 0,
          once: c.source === "contact_once",
          perfect: true,
          unconfirmed: !c.confirmed,
          signInUrl: `${PUBLIC_ORIGIN}/r/${links.signIn}`,
          stopUrl: unsubscribeUrl,
          policy: info.policy,
        }),
      });
      await sql`INSERT INTO perfect_notified (user_id, other_id) VALUES (${c.user_id}, ${d.other_id}) ON CONFLICT DO NOTHING`;
      result.sent++;
      await increment(sql, "notify_email_sent", info.campaign).catch(() => {});
    } catch (err) {
      console.error("perfect twin email failed", err);
      result.failed++;
      await (err instanceof RejectedAddress ? giveUp(c, links) : giveBack(c, links));
    }
  }
  return result;
}

/** Undoes a claim whose email wasn't sent, so the next run tries again. */
async function giveBack(c: Claimed, links: EmailLinks) {
  await dropEmailLinks(links);
  await sql`
    UPDATE notify_emails SET sent_count = sent_count - 1, last_sent_at = ${c.prev_sent_at}
    WHERE user_id = ${c.user_id}`.catch(() => {});
  await unmarkFirst(c);
  await increment(sql, "notify_email_failed", "direct").catch(() => {});
}

/**
 * For an address the email service refused: nothing went out, and nothing will, so this card's match
 * emails stop (sent_count reaches max_sends) instead of the claim going back to fail again every hour
 * and keep its place at the front of the line.
 */
async function giveUp(c: Claimed, links: EmailLinks) {
  await dropEmailLinks(links);
  await sql`UPDATE notify_emails SET sent_count = max_sends WHERE user_id = ${c.user_id}`.catch(() => {});
  await unmarkFirst(c);
  await increment(sql, "notify_email_failed", "direct").catch(() => {});
}

/** Frees an unconfirmed address's one email again, when the email the claim marked it for didn't go out. */
async function unmarkFirst(c: Claimed) {
  if (c.confirmed) return;
  await sql`
    UPDATE notify_addresses SET first_sent_at = NULL
    WHERE address_hash = ${c.hash} AND confirmed_at IS NULL`.catch(() => {});
}

/**
 * Someone opened a match email's sign-in button (/r/<token>): the address it was sent to is theirs, so
 * it's confirmed and gets the usual limits from then on. Only a match email's token carries an address
 * (sessions.address_hash), and it confirms the address that email went to, never the card's current one.
 * Never throws: a failure here mustn't stop the sign-in.
 */
export async function confirmFromEmailLink(token: string) {
  try {
    await sql`
      INSERT INTO notify_addresses (address_hash, confirmed_at)
      SELECT address_hash, now() FROM sessions
      WHERE token_hash = ${hashToken(token)} AND address_hash IS NOT NULL AND expires_at > now()
      ON CONFLICT (address_hash) DO UPDATE SET confirmed_at = EXCLUDED.confirmed_at
        WHERE notify_addresses.confirmed_at IS NULL`;
  } catch (err) {
    console.error("confirming a match email address failed", err);
  }
}

/** The yeses still waiting on `userId`: confirmations to them that they haven't answered or hidden. */
function waitingOn(userId: postgres.PendingQuery<postgres.Row[]>, extra: postgres.PendingQuery<postgres.Row[]>) {
  return sql`
    SELECT c.created_at FROM confirmations c
    WHERE c.to_user = ${userId} ${extra}
      AND NOT EXISTS (SELECT 1 FROM confirmations r WHERE r.from_user = c.to_user AND r.to_user = c.from_user)
      AND NOT EXISTS (SELECT 1 FROM dismissals d WHERE d.from_user = c.to_user AND d.to_user = c.from_user)`;
}

/**
 * Yeses back that `userId` hasn't seen: they said yes first, the other person answered later, and they
 * haven't opened their matches since (users.last_seen_at moves on a day's first visit, so a yes back
 * on a day they'd already visited can still count: one email too many beats a contact nobody sees).
 */
function yesBacks(userId: postgres.PendingQuery<postgres.Row[]>, extra: postgres.PendingQuery<postgres.Row[]>) {
  return sql`
    SELECT c.created_at FROM confirmations c
    JOIN confirmations r ON r.from_user = c.to_user AND r.to_user = c.from_user AND r.created_at < c.created_at
    JOIN users seen ON seen.id = c.to_user
    WHERE c.to_user = ${userId} ${extra}
      AND c.created_at > coalesce(seen.last_seen_at, seen.created_at)`;
}

/** Match emails sent today, across all campaigns, for the daily cap. */
export async function sentToday() {
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT coalesce(sum(count), 0)::int AS n FROM analytics_daily
    WHERE day = current_date AND event = 'notify_email_sent'`;
  return n;
}

type EmailLinks = { signIn: string; stop: string };

const newEmailLinks = (): EmailLinks => ({
  signIn: randomBytes(24).toString("base64url"),
  stop: randomBytes(24).toString("base64url"),
});

/**
 * Stores one email's two tokens: a sign-in that expires, and a stop link that can't sign in. The
 * sign-in carries the address the email goes to, which opening it confirms (confirmFromEmailLink).
 */
async function saveEmailLinks(c: Claimed, links: EmailLinks) {
  await sql.begin(async (tx) => {
    // Expired email sign-ins are of no use to anyone, so each email clears them out.
    await tx`DELETE FROM sessions WHERE expires_at < now()`;
    await tx`
      INSERT INTO sessions (token_hash, user_id, expires_at, address_hash)
      VALUES (${hashToken(links.signIn)}, ${c.user_id}, now() + make_interval(days => ${EMAIL_SIGNIN_TTL_DAYS}), ${c.hash})`;
    await tx`INSERT INTO stop_tokens (token_hash, user_id) VALUES (${hashToken(links.stop)}, ${c.user_id})`;
  });
}

/** Undoes saveEmailLinks for an email that wasn't sent. */
async function dropEmailLinks(links: EmailLinks) {
  await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(links.signIn)}`.catch(() => {});
  await sql`DELETE FROM stop_tokens WHERE token_hash = ${hashToken(links.stop)}`.catch(() => {});
}

/**
 * The card a stop link belongs to: its stop_tokens row, or, for emails sent before stop links had
 * their own token, the email's sign-in token (a sessions row with no expiry).
 */
const stopLinkOwner = (token: string) => sql`
  SELECT user_id FROM stop_tokens WHERE token_hash = ${hashToken(token)}
  UNION ALL
  SELECT user_id FROM sessions WHERE token_hash = ${hashToken(token)} AND expires_at IS NULL
  LIMIT 1`;

/** "Stop emailing me", from the link in an email or the mail app's unsubscribe button. */
export async function stopByToken(token: string) {
  const [row] = await sql<{ campaign: string }[]>`
    WITH owner AS (${stopLinkOwner(token)}),
    gone AS (
      DELETE FROM notify_emails n USING owner o
      WHERE n.user_id = o.user_id
      RETURNING n.user_id
    ),
    -- News emails go to the same address, so stopping match emails stops those too (lib/policy.ts).
    news AS (
      UPDATE consents c SET withdrawn_at = now() FROM owner o
      WHERE c.user_id = o.user_id AND c.kind = 'news' AND c.withdrawn_at IS NULL
    )
    SELECT u.campaign FROM gone JOIN users u ON u.id = gone.user_id`;
  if (row) await increment(sql, "notify_stopped", row.campaign).catch(() => {});
  return !!row;
}

/** Whether a stop link is real. */
export async function isEmailToken(token: string) {
  const [row] = await stopLinkOwner(token);
  return !!row;
}
