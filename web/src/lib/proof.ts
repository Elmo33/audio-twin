import "server-only";
import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type postgres from "postgres";
import { sql } from "./db";
import { MADE_TOGETHER_SEC, RADIUS_KM } from "./match";
import { longClient } from "./stats";

/**
 * The home page's answer to "is it real?". Every twin card is compared with every listener it could
 * describe (within RADIUS_KM of the card's city, age within a year, same star sign: the matcher's own
 * rule), and we count how many things agree: those 3, plus
 * listening time, joined month and joined year (card vs. that person's own answers), and the artist
 * hop, shared song and genre on the two "How you're connected" screens (card vs. that person's own
 * twin card). 9 at most.
 *
 * The top-artist count, top-song count and listening age are left out on purpose (tried in v2, 6 Dec
 * 2026): they're small numbers strangers share by luck, so they lifted the top row from 10 to 36 and
 * let fake cards reach 8. Matching still uses them; the proof doesn't.
 *
 * A card only counts when its city is in another country than its owner's own: Spotify only pairs
 * people in different countries, so any other card can't be a real twin card.
 *
 * A pair whose two cards were saved within MADE_TOGETHER_SEC of each other doesn't count either
 * (see match.ts): made together, not found.
 *
 * Four more things keep a pair out, on both sides of the comparison (real and fake):
 * - Both cards show the same gifted song with the same play count. That song comes from the other
 *   person's own library, so on two real cards it differs; the same one twice means one card was copied
 *   from the other (Dec 2026: 6 of 11,140 twin yeses).
 * - Either person said "No, that's not my twin" to the other.
 * - People are counted once: accounts with the same contact are one person, and so are accounts with no
 *   contact whose two cards are identical (someone who filled in the same card twice).
 * - Both people said yes to the same third person: one listener hardly ever fits two twins' cards in
 *   different countries, so it means one person ran both accounts.
 *
 * The control: the same check with every card's star sign flipped to the opposite one. Those pairs
 * only line up by coincidence, so they show what chance alone gets you. Each row shows its own fake
 * count: as of Dec 2026, fake cards reach 7 about half as often as real ones, and 8 or 9 never.
 *
 * Each pair is also split by way: "both ways" when each card describes the other person (city, age,
 * star sign, by the site's rule), else one-way (B is on A's card, but B's card shows someone else).
 * The music three compare the two cards, so a one-way pair only scores on them when the two people
 * share taste anyway: one-way pairs are rarer at the top (Dec 2026: 1 of 13 at 9, 8 of 30 at 8) but
 * still face the same fake-card control.
 *
 * Why there's no separate one-way scale on just the 6 things a card can check against the other
 * person: on those alone, fake cards match nearly as often as real ones (Dec 2026: 281 against 375 at
 * 6 of 6, in ~1.2 million tries each), so it would prove nothing.
 */
export type ProofStats = {
  /** distinct pairs of people whose best score is 9 or more, 8 and 7 */
  pairs9: number;
  pairs8: number;
  pairs7: number;
  /** of those, pairs where each person is on the other's card; the rest are one-way */
  both9: number;
  both8: number;
  both7: number;
  /** flipped-sign comparisons made */
  decoyTries: number;
  /** fake pairs of people (same rules as the real ones) whose best score is 9 or more, 8 and 7 */
  decoy9: number;
  decoy8: number;
  decoy7: number;
  /** decoy9 + decoy8, kept for numbers stored before the per-row split */
  decoy8plus: number;
  /** PROOF_VERSION when stored; older numbers are recomputed by the next cron */
  version?: number;
};

/** The top row of the home page: this many agreements or more. */
export const PROOF_TOP = 9;

/**
 * Bump when what's counted changes, so stored numbers are recomputed within the hour of a deploy, and
 * add a line to `t.how.counting.changes` (lib/copy.ts) saying what changed: the home page shows it.
 */
const PROOF_VERSION = 5;

/** How long the proof query may run. The cron's function may run for 300 s. */
export const PROOF_TIMEOUT_SEC = 240;

/** How old the stored numbers may get before the hourly cron recomputes them. */
const PROOF_MAX_AGE = "23 hours";

async function computeProof(db: postgres.Sql): Promise<ProofStats> {
  // artist_key (schema.sql) lowercases and strips spaces and punctuation, so "Bon Iver" = "bon iver".
  const [row] = await db<
    {
      pairs9: string;
      pairs8: string;
      pairs7: string;
      both9: string;
      both8: string;
      both7: string;
      decoy_tries: string;
      decoy9: string;
      decoy8: string;
      decoy7: string;
    }[]
  >`
    WITH signs(s, i) AS (VALUES ('Aries',0),('Taurus',1),('Gemini',2),('Cancer',3),('Leo',4),('Virgo',5),
      ('Libra',6),('Scorpio',7),('Sagittarius',8),('Capricorn',9),('Aquarius',10),('Pisces',11)),
    t AS (
      SELECT p.user_id, p.city_id, p.age, p.star_sign, o.s AS flipped
      FROM profiles p JOIN signs si ON si.s = p.star_sign JOIN signs o ON o.i = (si.i + 6) % 12
      -- Spotify's twins live in another country: a card naming a city in its owner's own country is no twin card
      JOIN cities pc ON pc.id = p.city_id
      JOIN profiles own ON own.user_id = p.user_id AND own.kind = 'me'
      JOIN cities oc ON oc.id = own.city_id
      WHERE p.kind = 'twin' AND pc.country <> oc.country),
    -- The matcher's own reach: anyone living within RADIUS_KM of the card's city ("close to"), age
    -- within a year. Worked out once per card city, and only for cities where someone lives.
    lived AS (SELECT DISTINCT city_id FROM profiles WHERE kind = 'me'),
    near AS MATERIALIZED (
      SELECT c.id AS card_city, n.id AS near_city
      FROM (SELECT DISTINCT city_id FROM t) tc
      JOIN cities c ON c.id = tc.city_id
      JOIN cities n ON ST_DWithin(n.geog, c.geog, ${RADIUS_KM * 1000})
      JOIN lived ON lived.city_id = n.id),
    cand AS (
      SELECT false AS decoy, t.user_id AS a, m.user_id AS b
      FROM t JOIN near ON near.card_city = t.city_id JOIN profiles m
        ON m.kind = 'me' AND m.city_id = near.near_city AND m.age BETWEEN t.age - 1 AND t.age + 1
        AND m.star_sign = t.star_sign AND m.user_id <> t.user_id
      UNION ALL
      SELECT true, t.user_id, m.user_id
      FROM t JOIN near ON near.card_city = t.city_id JOIN profiles m
        ON m.kind = 'me' AND m.city_id = near.near_city AND m.age BETWEEN t.age - 1 AND t.age + 1
        AND m.star_sign = t.flipped AND m.user_id <> t.user_id),
    sc AS (
      SELECT c.decoy, c.a, c.b, 3
        + coalesce(ta.listens = mb.listens, false)::int
        + coalesce(ta.joined_month = mb.joined_month, false)::int
        + coalesce(ta.joined_year = mb.joined_year, false)::int
        + coalesce(artist_key(ta.artist_a) = artist_key(tb.artist_a) AND artist_key(ta.artist_b) = artist_key(tb.artist_b), false)::int
        + coalesce(artist_key(ta.song) = artist_key(tb.song), false)::int
        + coalesce(artist_key(ta.genre) = artist_key(tb.genre), false)::int AS n
      FROM cand c
      JOIN profiles ta ON ta.user_id = c.a AND ta.kind = 'twin'
      JOIN profiles tb ON tb.user_id = c.b AND tb.kind = 'twin'
      JOIN profiles mb ON mb.user_id = c.b AND mb.kind = 'me'
      -- the same gifted song and play count on both cards: one card was copied from the other (plays
      -- first, so the song names are only normalised for the few pairs where they agree)
      WHERE NOT coalesce(ta.gifted_plays = tb.gifted_plays AND artist_key(ta.gifted_song) = artist_key(tb.gifted_song), false)),
    -- Only the top of the scale from here on: few rows, so the per-pair checks below are cheap.
    top AS (
      SELECT sc.* FROM sc
      WHERE sc.n >= 7
        AND NOT EXISTS (SELECT 1 FROM dismissals d
          WHERE (d.from_user = sc.a AND d.to_user = sc.b) OR (d.from_user = sc.b AND d.to_user = sc.a))),
    -- Count people, not accounts: accounts with the same contact are one person (people re-submit, and
    -- some fill in both sides of a pair), and so are accounts with no contact whose two cards are
    -- identical. A contact is compared without a leading "instagram:", "ig:", "@" and the like, and
    -- without spaces, so "instagram: anna" and "@anna" are one person. A pair of one person's own
    -- accounts is dropped. Accounts sharing a typed nickname aren't merged: many are just first names.
    who AS (
      SELECT u.id, u.created_at, coalesce(
        nullif(regexp_replace(
          regexp_replace(lower(trim(u.contact)), '^(instagram|insta|ig|discord|tiktok|snapchat|snap|twitter|x)\\s*[:-]\\s*', ''),
          '^@+|\\s+', '', 'g'), ''),
        'card:' || md5(concat_ws('|', m.city_id, m.age, m.star_sign, m.listens, m.joined_month, m.joined_year,
          w.city_id, w.age, w.star_sign, artist_key(w.artist_a), artist_key(w.artist_b), artist_key(w.genre),
          artist_key(w.song), artist_key(w.gifted_song), w.gifted_plays))) AS k
      FROM users u
      JOIN profiles m ON m.user_id = u.id AND m.kind = 'me'
      JOIN profiles w ON w.user_id = u.id AND w.kind = 'twin'
      WHERE u.id IN (SELECT a FROM top UNION SELECT b FROM top)),
    keyed AS (
      SELECT top.decoy, top.a, top.b, top.n, least(wa.k, wb.k) AS kx, greatest(wa.k, wb.k) AS ky
      FROM top JOIN who wa ON wa.id = top.a JOIN who wb ON wb.id = top.b
      WHERE wa.k <> wb.k AND abs(extract(epoch FROM wa.created_at - wb.created_at)) >= ${MADE_TOGETHER_SEC}),
    -- Both ways: each card describes the other person by the site's own rule (lib/match.ts): within
    -- RADIUS_KM, age within a year, same star sign, blanks skipped. Only for real pairs.
    tagged AS (
      SELECT k.*, NOT k.decoy AND (
        SELECT bool_and(coalesce(ST_DWithin(cc.geog, cs.geog, ${RADIUS_KM * 1000}::float8), false)
          AND coalesce(abs(c.age - s.age) <= 1, true) AND coalesce(c.star_sign = s.star_sign, true))
        FROM (VALUES (k.a, k.b), (k.b, k.a)) v(card_of, self_of)
        JOIN profiles c ON c.user_id = v.card_of AND c.kind = 'twin'
        JOIN profiles s ON s.user_id = v.self_of AND s.kind = 'me'
        LEFT JOIN cities cc ON cc.id = c.city_id
        LEFT JOIN cities cs ON cs.id = s.city_id) AS mutual
      FROM keyed k),
    -- A pair can be found from either person's card and from several accounts: count it once, at its
    -- best score.
    -- Both people said "that's my twin" (or cousin) to the same third person. Spotify's twins live in
    -- different countries, so one listener hardly ever fits both their cards: it means one person was
    -- browsing with both accounts (Dec 2026: the "TWIN WHERE ARE U" account confirmed a Helsinki
    -- listener only the other side's card could have shown it).
    shared_yes AS (
      SELECT DISTINCT least(wa.k, wb.k) AS kx, greatest(wa.k, wb.k) AS ky
      FROM who wa
      JOIN confirmations x ON x.from_user = wa.id
      JOIN confirmations y ON y.to_user = x.to_user
      JOIN who wb ON wb.id = y.from_user AND wb.k <> wa.k
      WHERE x.to_user NOT IN (SELECT w.id FROM who w WHERE w.k IN (wa.k, wb.k))),
    people AS (
      SELECT decoy, kx, ky, max(n) AS n, bool_or(mutual) AS mutual FROM tagged
      WHERE (kx, ky) NOT IN (SELECT kx, ky FROM shared_yes)
      GROUP BY 1, 2, 3),
    decoys AS (
      SELECT count(*) AS tries FROM sc WHERE decoy)
    SELECT
      count(*) FILTER (WHERE NOT decoy AND n >= ${PROOF_TOP}) AS pairs9,
      count(*) FILTER (WHERE NOT decoy AND n = 8) AS pairs8,
      count(*) FILTER (WHERE NOT decoy AND n = 7) AS pairs7,
      count(*) FILTER (WHERE NOT decoy AND n >= ${PROOF_TOP} AND mutual) AS both9,
      count(*) FILTER (WHERE NOT decoy AND n = 8 AND mutual) AS both8,
      count(*) FILTER (WHERE NOT decoy AND n = 7 AND mutual) AS both7,
      (SELECT tries FROM decoys) AS decoy_tries,
      count(*) FILTER (WHERE decoy AND n >= ${PROOF_TOP}) AS decoy9,
      count(*) FILTER (WHERE decoy AND n = 8) AS decoy8,
      count(*) FILTER (WHERE decoy AND n = 7) AS decoy7
    FROM people`;
  const decoy9 = Number(row.decoy9);
  const decoy8 = Number(row.decoy8);
  return {
    pairs9: Number(row.pairs9),
    pairs8: Number(row.pairs8),
    pairs7: Number(row.pairs7),
    both9: Number(row.both9),
    both8: Number(row.both8),
    both7: Number(row.both7),
    decoyTries: Number(row.decoy_tries),
    decoy9,
    decoy8,
    decoy7: Number(row.decoy7),
    decoy8plus: decoy9 + decoy8,
    version: PROOF_VERSION,
  };
}

/**
 * Recomputes and stores the numbers if the stored ones are older than PROOF_MAX_AGE (or missing).
 * Returns null when they were still fresh. Run by the proof cron every hour, so they're there within
 * the hour after a deploy and then refresh about once a day.
 */
export async function saveProofIfStale(): Promise<ProofStats | null> {
  // Numbers counted the old way count as stale, so a deploy replaces them within the hour.
  const [fresh] = await sql`
    SELECT 1 FROM proof_stats
    WHERE id = 1 AND computed_at > now() - ${PROOF_MAX_AGE}::interval AND stats->>'version' = ${String(PROOF_VERSION)}`;
  if (fresh) return null;
  const db = longClient(PROOF_TIMEOUT_SEC);
  try {
    const stats = await computeProof(db);
    await sql`
      INSERT INTO proof_stats (id, stats, computed_at) VALUES (1, ${sql.json(stats)}, now())
      ON CONFLICT (id) DO UPDATE SET stats = EXCLUDED.stats, computed_at = EXCLUDED.computed_at`;
    revalidateTag("proof-stats", { expire: 0 });
    return stats;
  } finally {
    await db.end({ timeout: 5 });
  }
}

/** The numbers the cron last stored, or null (none yet, or unreadable): the section then hides. */
export async function getProof(): Promise<ProofStats | null> {
  try {
    return await cachedProof();
  } catch (err) {
    unstable_rethrow(err);
    console.error("proof stats failed", err);
    return null;
  }
}

async function cachedProof(): Promise<ProofStats | null> {
  "use cache: remote";
  cacheTag("proof-stats");
  cacheLife({ stale: 300, revalidate: 3600, expire: 86400 });
  const [row] = await sql<{ stats: ProofStats }[]>`SELECT stats FROM proof_stats WHERE id = 1`;
  return row?.stats ?? null;
}
