import "server-only";
import { after } from "next/server";
import type postgres from "postgres";
import { sql } from "./db";

/** How a day's visit arrived: the site itself, or a match email's sign-in button. */
export type VisitVia = "site" | "email";

/**
 * Notes that this card's owner opened their matches today, to count how many people come back
 * (db/returns.mjs). One row per card per UTC day, deleted with the card. A day reached through a match
 * email is kept as "email" even if the person also came in on their own that day.
 */
export async function saveVisit(userId: string, via: VisitVia, db: postgres.Sql = sql) {
  // The day's first visit also moves users.last_seen_at, which v2 retention counts from (lib/policy.ts):
  // at most one extra write per card per day, and none on later visits that day.
  await db`
    WITH v AS (
      INSERT INTO visits (user_id, day, via) VALUES (${userId}, (now() AT TIME ZONE 'UTC')::date, ${via})
      ON CONFLICT (user_id, day) DO UPDATE SET via = 'email' WHERE excluded.via = 'email' AND visits.via <> 'email'
      RETURNING (xmax = 0) AS first
    )
    UPDATE users SET last_seen_at = now() WHERE id = ${userId} AND EXISTS (SELECT 1 FROM v WHERE first)`;
}

/** saveVisit once the response has been sent, so it never slows a page down or breaks it. */
export function recordVisit(userId: string, via: VisitVia = "site") {
  try {
    after(async () => {
      try {
        await saveVisit(userId, via);
      } catch (err) {
        console.error("visit log failed", err);
      }
    });
  } catch {
    // Outside a request (tests calling a route directly): there's no visit to count.
  }
}

/**
 * This card's owner has just been shown who said yes back (the matches list, or the match itself), so
 * no email about it is needed: moves users.last_seen_at past those yeses, which is what the email
 * checks (yesBacks in notify.ts). saveVisit only moves it on a day's first visit, so without this a yes
 * back seen later that same day was still emailed. Writes nothing when there's no unseen yes back.
 */
export async function saveYesBacksSeen(userId: string, db: postgres.Sql = sql) {
  await db`
    UPDATE users u SET last_seen_at = now()
    WHERE u.id = ${userId} AND EXISTS (
      SELECT 1 FROM confirmations c
      JOIN confirmations r ON r.from_user = c.to_user AND r.to_user = c.from_user AND r.created_at < c.created_at
      WHERE c.to_user = u.id AND c.created_at > coalesce(u.last_seen_at, u.created_at))`;
}

/** saveYesBacksSeen once the response has been sent, like recordVisit. */
export function recordYesBacksSeen(userId: string) {
  try {
    after(async () => {
      try {
        await saveYesBacksSeen(userId);
      } catch (err) {
        console.error("yes-back seen mark failed", err);
      }
    });
  } catch {
    // Outside a request: nothing was shown to anyone.
  }
}
