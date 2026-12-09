import { increment } from "./analytics";
import { sql } from "./db";

export type ConfirmKind = "twin" | "cousin";

/**
 * Records that `fromId` confirmed `toId`, as their twin or as an audio cousin. When this completes a
 * mutual confirmation, the pair is stored once in confirmed_pairs and counted once, even under
 * retries or both users confirming at once. It's a twin pair only if both said twin; otherwise
 * they're audio cousins, counted separately and never as a perfect pair.
 */
export async function confirmPair(
  fromId: string,
  toId: string,
  campaign: string,
  opts: {
    /** "twin" (default) or "cousin" */
    kind?: ConfirmKind;
    /** whether this pair is a perfect (mutual) match; counted once, together with the pair itself */
    perfect?: boolean;
    /** test seam: runs inside the transaction just before commit */
    beforeCommit?: () => Promise<void>;
  } = {},
) {
  const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
  const result = await sql.begin(async (tx) => {
    // Serializes both directions of the same pair so neither transaction misses the other's row.
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${a + ":" + b}, 0))`;
    // A retry keeps the first answer: the page only offers a choice before either is stored.
    await tx`
      INSERT INTO confirmations (from_user, to_user, kind)
      VALUES (${fromId}, ${toId}, ${opts.kind ?? "twin"}) ON CONFLICT DO NOTHING`;
    const rows = await tx<{ from_user: string; kind: ConfirmKind }[]>`
      SELECT from_user, kind FROM confirmations
      WHERE (from_user = ${fromId} AND to_user = ${toId}) OR (from_user = ${toId} AND to_user = ${fromId})`;
    let outcome: { mutual: boolean; counted: boolean; kind?: ConfirmKind } = { mutual: false, counted: false };
    if (rows.length === 2) {
      const kind: ConfirmKind = rows.every((r) => r.kind === "twin") ? "twin" : "cousin";
      const inserted = await tx`
        INSERT INTO confirmed_pairs (user_a, user_b, kind) VALUES (${a}, ${b}, ${kind})
        ON CONFLICT DO NOTHING RETURNING 1`;
      if (inserted.length > 0) {
        if (kind === "cousin") {
          await increment(tx, "cousin_pair_confirmed", campaign);
        } else {
          await increment(tx, "pair_confirmed", campaign);
          if (opts.perfect) await increment(tx, "perfect_pair_confirmed", campaign);
        }
      }
      outcome = { mutual: true, counted: inserted.length > 0, kind };
    }
    await opts.beforeCommit?.();
    return outcome;
  });
  return result;
}

/**
 * "No, that's not my twin": `fromId` stops seeing `toId` in their matches. Removes `fromId`'s own yes
 * (or cousin) to them, if any. `toId` isn't told and still sees `fromId`. Does nothing once both have
 * confirmed: contacts are already swapped by then. Returns whether a new "no" was stored.
 */
export async function dismissPair(fromId: string, toId: string): Promise<boolean> {
  const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
  return sql.begin(async (tx) => {
    // same lock as confirmPair, so a "no" can't cross a "yes" that completes the pair
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${a + ":" + b}, 0))`;
    const [done] = await tx`SELECT 1 FROM confirmed_pairs WHERE user_a = ${a} AND user_b = ${b}`;
    if (done) return false;
    await tx`DELETE FROM confirmations WHERE from_user = ${fromId} AND to_user = ${toId}`;
    const inserted = await tx`
      INSERT INTO dismissals (from_user, to_user) VALUES (${fromId}, ${toId})
      ON CONFLICT DO NOTHING RETURNING 1`;
    return inserted.length > 0;
  });
}

/**
 * Takes back `fromId`'s yes (or cousin) to `toId`: a mistap, or a change of mind. Before `toId` has
 * answered, that's all it does, and `toId` stays in the list. Once both had confirmed it also ends the
 * pair, so neither sees the other's contact any more (each may already have), drops story sign-ups
 * that no longer have a confirmed pair behind them, and hides `toId` like a "not my twin" so they
 * don't sit in "said yes to you". `toId` isn't told; their own yes stays and reads as unanswered.
 * The day's counters (lib/analytics.ts) only ever go up, so a pair counted as confirmed stays counted.
 * Returns what was undone: nothing, a one-sided yes, or a confirmed pair.
 */
export async function undoYes(fromId: string, toId: string): Promise<"none" | "yes" | "pair"> {
  const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
  return sql.begin(async (tx) => {
    // same lock as confirmPair, so an undo can't cross the yes that completes the pair
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${a + ":" + b}, 0))`;
    const removed = await tx`DELETE FROM confirmations WHERE from_user = ${fromId} AND to_user = ${toId} RETURNING 1`;
    if (removed.length === 0) return "none";
    const pair = await tx`DELETE FROM confirmed_pairs WHERE user_a = ${a} AND user_b = ${b} RETURNING 1`;
    if (pair.length === 0) return "yes";
    // Mine goes with my yes. Theirs stays only where a sign-up doesn't need the pair: a v2 card that
    // said "twin" (storyOpen in lib/policy.ts).
    await tx`
      DELETE FROM story_optins s USING users u
      WHERE u.id = s.user_id
        AND ((s.user_id = ${fromId} AND s.other_id = ${toId})
          OR (s.user_id = ${toId} AND s.other_id = ${fromId} AND NOT (u.policy = 2 AND EXISTS (
                SELECT 1 FROM confirmations c WHERE c.from_user = ${toId} AND c.to_user = ${fromId} AND c.kind = 'twin'))))`;
    await tx`INSERT INTO dismissals (from_user, to_user) VALUES (${fromId}, ${toId}) ON CONFLICT DO NOTHING`;
    return "pair";
  });
}

/** Undoes dismissPair: `toId` shows up in `fromId`'s matches again (if they still match). */
export async function undismissPair(fromId: string, toId: string) {
  await sql`DELETE FROM dismissals WHERE from_user = ${fromId} AND to_user = ${toId}`;
}

/** The people `userId` said aren't their twin, newest first, for the "Hidden" list and its undo. */
export async function getHidden(userId: string): Promise<{ id: string; alias: string }[]> {
  return sql<{ id: string; alias: string }[]>`
    SELECT u.id, u.alias FROM dismissals d JOIN users u ON u.id = d.to_user
    WHERE d.from_user = ${userId} ORDER BY d.created_at DESC`;
}
