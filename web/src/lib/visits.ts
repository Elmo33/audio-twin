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
  await db`
    INSERT INTO visits (user_id, day, via) VALUES (${userId}, (now() AT TIME ZONE 'UTC')::date, ${via})
    ON CONFLICT (user_id, day) DO UPDATE SET via = 'email' WHERE excluded.via = 'email' AND visits.via <> 'email'`;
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
