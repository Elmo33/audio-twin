import "server-only";
import type postgres from "postgres";
import { sql } from "./db";

/**
 * Which privacy policy a card follows (users.policy). Cards made before the update stay on v1 for good,
 * unless their owner moves them with "Keep looking for my twin" (keepCard), which is recorded in
 * consents. Archived text: /privacy/v1.
 *  - v1: everything deleted 60 days after the card was made.
 *  - v2: kept while it's used, deleted after INACTIVE_MONTHS without a visit or a save.
 * The form sends the version it showed (Submission.policy), so a page loaded before the update saves a v1 card.
 */
export { CURRENT_POLICY, type Policy } from "./policy-version";
import type { Policy } from "./policy-version";

export const V1_RETENTION_DAYS = 60;
export const INACTIVE_MONTHS = 24;

/** The policy a new card gets from what the form sent: only an exact 2 is v2, anything else is v1. */
export const policyFromForm = (sent: unknown): Policy => (sent === 2 ? 2 : 1);

type Db = postgres.Sql | postgres.TransactionSql;

/**
 * Deletes cards past their policy's retention, and with them (ON DELETE CASCADE) everything that hangs
 * off them, including rows shared with another person's card. Each statement reads only its own
 * partial index (users_v1_created_idx, users_v2_seen_idx; see setup.mjs).
 */
export async function deleteExpiredCards(db: Db = sql) {
  const v1 = await db`
    DELETE FROM users WHERE policy = 1 AND created_at < now() - make_interval(days => ${V1_RETENTION_DAYS})`;
  const v2 = await db`
    DELETE FROM users WHERE policy = 2
      AND coalesce(last_seen_at, created_at) < now() - make_interval(months => ${INACTIVE_MONTHS})`;
  return { v1: v1.count, v2: v2.count };
}

/** "Keep looking for my twin": moves a v1 card to v2, with the consent that allows it. False if it wasn't v1. */
export async function keepCard(userId: string, db: postgres.Sql = sql) {
  return db.begin(async (tx) => {
    const moved = await tx`UPDATE users SET policy = 2, last_seen_at = now() WHERE id = ${userId} AND policy = 1 RETURNING 1`;
    if (!moved.length) return false;
    await tx`
      INSERT INTO consents (user_id, kind, policy) VALUES (${userId}, 'keep_card', 2)
      ON CONFLICT (user_id, kind) DO UPDATE SET granted_at = now(), withdrawn_at = NULL, policy = 2`;
    return true;
  });
}

/**
 * "Go back to 60 days": withdraws keep_card. The card returns to v1, and if it's already older than
 * 60 days it's deleted, as v1 promises. Only for cards moved by keepCard: a card made under v2 has
 * nothing to go back to. Returns what happened.
 */
export async function goBackTo60Days(userId: string, db: postgres.Sql = sql): Promise<"v1" | "deleted" | null> {
  return db.begin(async (tx) => {
    const [kept] = await tx<{ old: boolean }[]>`
      SELECT u.created_at < now() - make_interval(days => ${V1_RETENTION_DAYS}) AS old
      FROM consents c JOIN users u ON u.id = c.user_id
      WHERE c.user_id = ${userId} AND c.kind = 'keep_card' AND c.withdrawn_at IS NULL AND u.policy = 2
      FOR UPDATE OF u`;
    if (!kept) return null;
    if (kept.old) {
      await tx`DELETE FROM users WHERE id = ${userId}`;
      return "deleted";
    }
    await tx`UPDATE users SET policy = 1 WHERE id = ${userId}`;
    // v1 only takes story sign-ups once both have confirmed (storyOpen): drop the ones made before that
    await tx`
      DELETE FROM story_optins s WHERE s.user_id = ${userId}
        AND NOT EXISTS (SELECT 1 FROM confirmed_pairs p
          WHERE p.user_a = least(s.user_id, s.other_id) AND p.user_b = greatest(s.user_id, s.other_id))`;
    await tx`
      UPDATE consents SET withdrawn_at = now()
      WHERE user_id = ${userId} AND kind IN ('keep_card', 'news') AND withdrawn_at IS NULL`;
    return "v1";
  });
}

/** Whether this card was moved to v2 by keepCard (so it can go back), and whether it's past 60 days. */
export async function keptCard(userId: string) {
  const [row] = await sql<{ old: boolean }[]>`
    SELECT u.created_at < now() - make_interval(days => ${V1_RETENTION_DAYS}) AS old
    FROM consents c JOIN users u ON u.id = c.user_id
    WHERE c.user_id = ${userId} AND c.kind = 'keep_card' AND c.withdrawn_at IS NULL AND u.policy = 2`;
  return row ? { old: row.old } : null;
}

/**
 * Whether this person can sign up to share their story about this match. v1 promised it only once both
 * have confirmed; v2 also lets you sign up as soon as you've said "yes, that's my twin" yourself, since
 * most twins are one-way and the other person may never come back. A cousin-only yes doesn't count.
 * The server action checks the same rule against the database (mayShareStory).
 */
export const storyOpen = (policy: Policy, mine: "twin" | "cousin" | null, both: boolean) =>
  both || (policy === 2 && mine === "twin");

/** storyOpen, read from the database: the same rule the matches page shows. */
export async function mayShareStory(user: { id: string; policy: Policy }, otherId: string): Promise<boolean> {
  const [a, b] = user.id < otherId ? [user.id, otherId] : [otherId, user.id];
  const [row] = await sql<{ mine: "twin" | "cousin" | null; both: boolean }[]>`
    SELECT
      (SELECT kind FROM confirmations WHERE from_user = ${user.id} AND to_user = ${otherId}) AS mine,
      EXISTS (SELECT 1 FROM confirmed_pairs WHERE user_a = ${a} AND user_b = ${b}) AS both`;
  return storyOpen(user.policy, row?.mine ?? null, !!row?.both);
}

/** News emails (v2 cards only): on when ticked, off otherwise. Needs a match-email address to go to. */
export async function setNews(db: Db, userId: string, on: boolean) {
  if (on)
    await db`
      INSERT INTO consents (user_id, kind, policy)
      SELECT id, 'news', 2 FROM users WHERE id = ${userId} AND policy = 2
      ON CONFLICT (user_id, kind) DO UPDATE SET granted_at = now(), withdrawn_at = NULL`;
  else await db`UPDATE consents SET withdrawn_at = now() WHERE user_id = ${userId} AND kind = 'news' AND withdrawn_at IS NULL`;
}

