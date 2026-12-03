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
