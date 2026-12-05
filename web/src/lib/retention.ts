import "server-only";
import type postgres from "postgres";
import { sql } from "./db";
import { FEEDBACK_RETENTION_DAYS } from "./feedback";
import { INACTIVE_MONTHS, V1_RETENTION_DAYS } from "./policy";

/** IP hashes in rate_limits are kept this long at most (the longest window is a day). */
export const RATE_LIMIT_RETENTION_HOURS = 24;

/**
 * Deletes everything past the retention the privacy policy promises. Run by the stats cron every 30
 * minutes, so the promise holds on quiet days too. Submitting a card and sending a report still clear
 * their own tables as well. Each step is its own statement: one failing doesn't stop the rest.
 */
export async function purgeExpired(db: postgres.Sql = sql) {
  const steps = {
    // Cards, and with them (ON DELETE CASCADE) answers, sessions, match emails, story sign-ups and any
    // row shared with another card. Each by its privacy policy (lib/policy.ts, same as deleteExpiredCards).
    cards: db`DELETE FROM users WHERE policy = 1 AND created_at < now() - make_interval(days => ${V1_RETENTION_DAYS})`,
    cardsV2: db`
      DELETE FROM users WHERE policy = 2
        AND coalesce(last_seen_at, created_at) < now() - make_interval(months => ${INACTIVE_MONTHS})`,
    // Hashed match-email addresses and whether they're confirmed. Not deleted with a card (see schema.sql),
    // so they're kept 60 days from when they were made, under both policies.
    emailAddresses: db`DELETE FROM notify_addresses WHERE created_at < now() - make_interval(days => ${V1_RETENTION_DAYS})`,
    reports: db`DELETE FROM reports WHERE created_at < now() - make_interval(days => ${FEEDBACK_RETENTION_DAYS})`,
    ipHashes: db`DELETE FROM rate_limits WHERE window_start < now() - make_interval(hours => ${RATE_LIMIT_RETENTION_HOURS})`,
    emailSignIns: db`DELETE FROM sessions WHERE expires_at < now()`,
    handoffs: db`DELETE FROM handoffs WHERE expires_at < now()`,
  };
  const removed: Record<string, number> = {};
  for (const [name, query] of Object.entries(steps)) {
    try {
      removed[name] = (await query).count;
    } catch (err) {
      console.error(`retention: ${name} failed`, err);
      removed[name] = -1;
    }
  }
  return removed;
}
