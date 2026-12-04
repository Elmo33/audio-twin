import "server-only";
import { sql } from "./db";

/** How long a card is kept, counted from when it was first saved. Editing it doesn't extend this. */
export const RETENTION_DAYS = 60;

/**
 * True for a `users` row that is still inside its retention period. Every query that reads a person
 * by session, link or id includes it, so a card past its time is gone for everyone the moment it
 * expires, whether or not the purge has reached it yet.
 */
export const NOT_EXPIRED = sql`created_at > now() - make_interval(days => ${RETENTION_DAYS})`;

/** Expired cards deleted per statement. Each takes its profiles and confirmations with it. */
export const PURGE_BATCH = 1_000;
// Stops starting new batches after this long, well inside the cron route's maxDuration. Whatever is
// left waits for the next run.
const PURGE_BUDGET_MS = 40_000;

export type PurgeResult = {
  /** expired cards deleted in this run */
  users: number;
  /** rate-limit rows (hashed network addresses) deleted in this run */
  rateLimits: number;
  /** false when the time budget ran out with expired cards still left */
  done: boolean;
};

/**
 * Deletes everything past its retention period: cards older than RETENTION_DAYS, and rate-limit
 * windows older than a day (the longest window there is). Run by the cron route, not by page views
 * or saves, so it happens even when nobody is using the site.
 *
 * Cards go in batches, oldest first: a launch day's worth expires within hours of each other, and one
 * statement deleting all of them would run past the query timeout and delete nothing.
 */
export async function purgeExpired({ batch = PURGE_BATCH, budgetMs = PURGE_BUDGET_MS } = {}): Promise<PurgeResult> {
  const deadline = Date.now() + budgetMs;
  const limits = await sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`;

  let users = 0;
  let done = false;
  while (!done && Date.now() < deadline) {
    // SKIP LOCKED: two overlapping runs take different rows instead of waiting on each other.
    const deleted = await sql`
      DELETE FROM users WHERE id IN (
        SELECT id FROM users
        WHERE created_at < now() - make_interval(days => ${RETENTION_DAYS})
        ORDER BY created_at
        LIMIT ${batch}
        FOR UPDATE SKIP LOCKED
      )`;
    users += deleted.count;
    done = deleted.count < batch;
  }
  return { users, rateLimits: limits.count, done };
}
