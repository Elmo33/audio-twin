import { randomBytes } from "node:crypto";
import type postgres from "postgres";
import { increment } from "./analytics";
import { sql } from "./db";
import { hashToken } from "./data";
import { PUBLIC_ORIGIN } from "./site";
import { matchEmail } from "./email-template";

/**
 * Match emails, of two kinds:
 * - "someone said you're their twin, come and answer" (runNotify);
 * - "we found your perfect twin": a two-way twin (each card describes the other) that neither has
 *   answered yet, so no yes will ever trigger the first kind (runPerfect).
 * Only people who asked for them get them (or, once, people added from an email they left as their
 * contact). Both kinds share the limits below.
 *
 * - Sent only when someone new has said yes since the last email, and at most one a day per person
 *   (MIN_GAP_HOURS), so three yeses in a day are one email.
 * - At most max_sends per person in total (3 for opt-ins, 1 for the one-off).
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

type Db = postgres.Sql | postgres.TransactionSql;

/** Turns match emails on (or changes the address) for a card, or off with null. */
export async function saveNotifyEmail(db: Db, userId: string, email: string | null, campaign: string) {
  if (email == null) {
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

export async function getNotify(userId: string) {
  const [row] = await sql<{ email: string; source: "opt_in" | "contact_once" }[]>`
    SELECT email, source FROM notify_emails WHERE user_id = ${userId}`;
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

type Claimed = {
  user_id: string;
  email: string;
  source: "opt_in" | "contact_once";
  prev_sent_at: Date | null;
};

/**
 * Sends the match emails that are due, up to `limit`. Each one is claimed before it's sent (so two
 * runs at once never send the same email twice) and given back if the send fails.
 */
export async function runNotify(send: Sender, limit: number) {
  const result = { sent: 0, failed: 0 };
  if (limit <= 0) return result;

  // Claims, in one statement, people with a new yes since their last email. A yes counts while it
  // still waits on them: they haven't answered it (yes or cousin) or hidden that person.
  const claimed = await sql<Claimed[]>`
    WITH due AS (
      SELECT n.user_id, n.last_sent_at AS prev_sent_at FROM notify_emails n
      WHERE n.sent_count < n.max_sends
        AND (n.last_sent_at IS NULL OR n.last_sent_at < now() - make_interval(hours => ${MIN_GAP_HOURS}))
        AND EXISTS (${waitingOn(sql`n.user_id`, sql`AND c.created_at > coalesce(n.last_sent_at, '-infinity')`)})
      ORDER BY n.source = 'contact_once', n.last_sent_at NULLS FIRST, n.created_at
      LIMIT ${limit}
      FOR UPDATE OF n SKIP LOCKED
    )
    UPDATE notify_emails n SET sent_count = n.sent_count + 1, last_sent_at = now()
    FROM due WHERE n.user_id = due.user_id
    RETURNING n.user_id, n.email, n.source, due.prev_sent_at`;

  for (const c of claimed) {
    const links = newEmailLinks();
    try {
      const [info] = await sql<{ alias: string; campaign: string; twins: number; cousins: number }[]>`
        SELECT u.alias, u.campaign,
          (SELECT count(*)::int FROM (${waitingOn(sql`u.id`, sql`AND c.kind = 'twin'`)}) w) AS twins,
          (SELECT count(*)::int FROM (${waitingOn(sql`u.id`, sql`AND c.kind = 'cousin'`)}) w) AS cousins
        FROM users u WHERE u.id = ${c.user_id}`;
      if (!info) continue; // the card was deleted since the claim, and its row with it
      await saveEmailLinks(c.user_id, links);
      const unsubscribeUrl = `${PUBLIC_ORIGIN}/u/${links.stop}`;
      await send({
        to: c.email,
        unsubscribeUrl,
        ...matchEmail({
          alias: info.alias,
          twins: info.twins,
          cousins: info.cousins,
          once: c.source === "contact_once",
          perfect: false,
          signInUrl: `${PUBLIC_ORIGIN}/r/${links.signIn}`,
          stopUrl: unsubscribeUrl,
        }),
      });
      result.sent++;
      await increment(sql, "notify_email_sent", info.campaign).catch(() => {});
    } catch (err) {
      console.error("match email failed", err);
      result.failed++;
      // Given back, so the next run tries again.
      await dropEmailLinks(links);
      await sql`
        UPDATE notify_emails SET sent_count = sent_count - 1, last_sent_at = ${c.prev_sent_at}
        WHERE user_id = ${c.user_id}`.catch(() => {});
      await increment(sql, "notify_email_failed", "direct").catch(() => {});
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

  // Who of them can be emailed now: has match emails, hasn't said yes to this twin (the yes email
  // covers that), and hasn't been told about them yet. One twin per person per email.
  const due = await sql<{ user_id: string; other_id: string }[]>`
    SELECT DISTINCT ON (s.u) s.u AS user_id, s.o AS other_id
    FROM jsonb_to_recordset(${sql.json(sides)}) AS s(u uuid, o uuid)
    JOIN notify_emails n ON n.user_id = s.u
    WHERE n.sent_count < n.max_sends
      AND (n.last_sent_at IS NULL OR n.last_sent_at < now() - make_interval(hours => ${MIN_GAP_HOURS}))
      AND NOT EXISTS (SELECT 1 FROM confirmations c WHERE c.from_user = s.u AND c.to_user = s.o)
      AND NOT EXISTS (SELECT 1 FROM perfect_notified pn WHERE pn.user_id = s.u AND pn.other_id = s.o)
    ORDER BY s.u
    LIMIT ${limit}`;

  for (const d of due) {
    // Claimed one at a time: a run at the same moment sees last_sent_at moved and skips them.
    const [c] = await sql<Claimed[]>`
      WITH prev AS (SELECT user_id, last_sent_at FROM notify_emails WHERE user_id = ${d.user_id} FOR UPDATE)
      UPDATE notify_emails n SET sent_count = n.sent_count + 1, last_sent_at = now()
      FROM prev
      WHERE n.user_id = prev.user_id AND n.sent_count < n.max_sends
        AND (n.last_sent_at IS NULL OR n.last_sent_at < now() - make_interval(hours => ${MIN_GAP_HOURS}))
      RETURNING n.user_id, n.email, n.source, prev.last_sent_at AS prev_sent_at`;
    if (!c) continue;
    const links = newEmailLinks();
    try {
      const [info] = await sql<{ alias: string; campaign: string }[]>`
        SELECT alias, campaign FROM users WHERE id = ${c.user_id}`;
      if (!info) continue;
      await saveEmailLinks(c.user_id, links);
      const unsubscribeUrl = `${PUBLIC_ORIGIN}/u/${links.stop}`;
      await send({
        to: c.email,
        unsubscribeUrl,
        ...matchEmail({
          alias: info.alias,
          twins: 1,
          cousins: 0,
          once: c.source === "contact_once",
          perfect: true,
          signInUrl: `${PUBLIC_ORIGIN}/r/${links.signIn}`,
          stopUrl: unsubscribeUrl,
        }),
      });
      await sql`INSERT INTO perfect_notified (user_id, other_id) VALUES (${c.user_id}, ${d.other_id}) ON CONFLICT DO NOTHING`;
      result.sent++;
      await increment(sql, "notify_email_sent", info.campaign).catch(() => {});
    } catch (err) {
      console.error("perfect twin email failed", err);
      result.failed++;
      await dropEmailLinks(links);
      await sql`
        UPDATE notify_emails SET sent_count = sent_count - 1, last_sent_at = ${c.prev_sent_at}
        WHERE user_id = ${c.user_id}`.catch(() => {});
      await increment(sql, "notify_email_failed", "direct").catch(() => {});
    }
  }
  return result;
}

/** The yeses still waiting on `userId`: confirmations to them that they haven't answered or hidden. */
function waitingOn(userId: postgres.PendingQuery<postgres.Row[]>, extra: postgres.PendingQuery<postgres.Row[]>) {
  return sql`
    SELECT 1 FROM confirmations c
    WHERE c.to_user = ${userId} ${extra}
      AND NOT EXISTS (SELECT 1 FROM confirmations r WHERE r.from_user = c.to_user AND r.to_user = c.from_user)
      AND NOT EXISTS (SELECT 1 FROM dismissals d WHERE d.from_user = c.to_user AND d.to_user = c.from_user)`;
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

/** Stores one email's two tokens: a sign-in that expires, and a stop link that can't sign in. */
async function saveEmailLinks(userId: string, links: EmailLinks) {
  await sql.begin(async (tx) => {
    // Expired email sign-ins are of no use to anyone, so each email clears them out.
    await tx`DELETE FROM sessions WHERE expires_at < now()`;
    await tx`
      INSERT INTO sessions (token_hash, user_id, expires_at)
      VALUES (${hashToken(links.signIn)}, ${userId}, now() + make_interval(days => ${EMAIL_SIGNIN_TTL_DAYS}))`;
    await tx`INSERT INTO stop_tokens (token_hash, user_id) VALUES (${hashToken(links.stop)}, ${userId})`;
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
