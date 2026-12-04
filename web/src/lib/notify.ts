import { randomBytes } from "node:crypto";
import type postgres from "postgres";
import { increment } from "./analytics";
import { sql } from "./db";
import { hashToken } from "./data";
import { PUBLIC_ORIGIN } from "./site";
import { matchEmail } from "./email-template";

/**
 * Match emails: "someone said you're their twin, come and answer". Only people who asked for them get
 * them (or, once, people db/notify-existing.mjs added from an email they left as their contact).
 *
 * - Sent only when someone new has said yes since the last email, and at most one a day per person
 *   (MIN_GAP_HOURS), so three yeses in a day are one email.
 * - At most max_sends per person in total (3 for opt-ins, 1 for the one-off).
 * - Nothing about the other person is in the email: just how many are waiting and a button.
 * - The button carries a fresh sign-in token (the sessions table), so it opens the matches on any
 *   device. The same token is the stop link.
 */

export const MIN_GAP_HOURS = 20;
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
    const token = randomBytes(24).toString("base64url");
    try {
      const [info] = await sql<{ alias: string; campaign: string; twins: number; cousins: number }[]>`
        SELECT u.alias, u.campaign,
          (SELECT count(*)::int FROM (${waitingOn(sql`u.id`, sql`AND c.kind = 'twin'`)}) w) AS twins,
          (SELECT count(*)::int FROM (${waitingOn(sql`u.id`, sql`AND c.kind = 'cousin'`)}) w) AS cousins
        FROM users u WHERE u.id = ${c.user_id}`;
      if (!info) continue; // the card was deleted since the claim, and its row with it
      await sql`INSERT INTO sessions (token_hash, user_id) VALUES (${hashToken(token)}, ${c.user_id})`;
      const unsubscribeUrl = `${PUBLIC_ORIGIN}/u/${token}`;
      await send({
        to: c.email,
        unsubscribeUrl,
        ...matchEmail({
          alias: info.alias,
          twins: info.twins,
          cousins: info.cousins,
          once: c.source === "contact_once",
          signInUrl: `${PUBLIC_ORIGIN}/r/${token}`,
          stopUrl: unsubscribeUrl,
        }),
      });
      result.sent++;
      await increment(sql, "notify_email_sent", info.campaign).catch(() => {});
    } catch (err) {
      console.error("match email failed", err);
      result.failed++;
      // Given back, so the next run tries again.
      await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`.catch(() => {});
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

/** "Stop emailing me", from the link in an email: the token is that email's sign-in token. */
export async function stopByToken(token: string) {
  const [row] = await sql<{ campaign: string }[]>`
    WITH gone AS (
      DELETE FROM notify_emails n USING sessions s
      WHERE s.token_hash = ${hashToken(token)} AND n.user_id = s.user_id
      RETURNING n.user_id
    )
    SELECT u.campaign FROM gone JOIN users u ON u.id = gone.user_id`;
  if (row) await increment(sql, "notify_stopped", row.campaign).catch(() => {});
  return !!row;
}

/** Whether a stop link is real: its token is a sign-in token from a match email. */
export async function isEmailToken(token: string) {
  const [row] = await sql`SELECT 1 FROM sessions WHERE token_hash = ${hashToken(token)}`;
  return !!row;
}
