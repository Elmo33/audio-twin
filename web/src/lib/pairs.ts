import { increment } from "./analytics";
import { sql } from "./db";

/**
 * Records that `fromId` confirmed `toId`. When this completes a mutual confirmation, the pair is
 * stored once in confirmed_pairs and counted once, even under retries or both users confirming at once.
 */
export async function confirmPair(
  fromId: string,
  toId: string,
  campaign: string,
  opts: {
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
    await tx`
      INSERT INTO confirmations (from_user, to_user)
      VALUES (${fromId}, ${toId}) ON CONFLICT DO NOTHING`;
    const reverse = await tx`
      SELECT 1 FROM confirmations WHERE from_user = ${toId} AND to_user = ${fromId}`;
    let outcome = { mutual: false, counted: false };
    if (reverse.length > 0) {
      const inserted = await tx`
        INSERT INTO confirmed_pairs (user_a, user_b) VALUES (${a}, ${b})
        ON CONFLICT DO NOTHING RETURNING 1`;
      if (inserted.length > 0) {
        await increment(tx, "pair_confirmed", campaign);
        if (opts.perfect) await increment(tx, "perfect_pair_confirmed", campaign);
      }
      outcome = { mutual: true, counted: inserted.length > 0 };
    }
    await opts.beforeCommit?.();
    return outcome;
  });
  return result;
}
