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
 * The control: the same check with every card's star sign flipped to the opposite one. Those pairs
 * only line up by coincidence, so they show what chance alone gets you. Pairs at 8 or 9 come from
 * real cards and (as of Dec 2026) never from the flipped ones.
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
  /** distinct pairs of people (accounts sharing a contact are one person) whose best score is 9 or more, 8 and 7 */
  pairs9: number;
  pairs8: number;
  pairs7: number;
  /** of those, pairs where each person is on the other's card; the rest are one-way */
  both9: number;
  both8: number;
  both7: number;
  /** flipped-sign comparisons made, and how many of them reached 8 or 9 */
  decoyTries: number;
  decoy8plus: number;
  /** PROOF_VERSION when stored; older numbers are recomputed by the next cron */
  version?: number;
};

/** The top row of the home page: this many agreements or more. */
export const PROOF_TOP = 9;

/** Bump when what's counted changes, so stored numbers are recomputed within the hour of a deploy. */
const PROOF_VERSION = 4;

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
      decoy8plus: string;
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
      JOIN profiles mb ON mb.user_id = c.b AND mb.kind = 'me'),
    -- A pair can be found from either person's card: count it once, at its better score.
    best AS (
      SELECT least(a, b) AS x, greatest(a, b) AS y, max(n) AS n FROM sc WHERE NOT decoy AND n >= 7 GROUP BY 1, 2),
    -- Both ways: each card describes the other person by the site's own rule (lib/match.ts): within
    -- RADIUS_KM, age within a year, same star sign, blanks skipped. Only run on the few pairs left.
    tagged AS (
      SELECT b.x, b.y, b.n, (
        SELECT bool_and(coalesce(ST_DWithin(cc.geog, cs.geog, ${RADIUS_KM * 1000}::float8), false)
          AND coalesce(abs(c.age - s.age) <= 1, true) AND coalesce(c.star_sign = s.star_sign, true))
        FROM (VALUES (b.x, b.y), (b.y, b.x)) v(card_of, self_of)
        JOIN profiles c ON c.user_id = v.card_of AND c.kind = 'twin'
        JOIN profiles s ON s.user_id = v.self_of AND s.kind = 'me'
        LEFT JOIN cities cc ON cc.id = c.city_id
        LEFT JOIN cities cs ON cs.id = s.city_id) AS mutual
      FROM best b),
    -- Count people, not accounts: accounts with the same contact are one person (people re-submit, and
    -- some fill in both sides of a pair), and a pair of one person's own accounts is dropped. No contact
    -- = the account alone. Accounts sharing a typed nickname aren't merged: many are just first names.
    keyed AS (
      SELECT tg.n, tg.mutual,
        coalesce(lower(nullif(trim(ux.contact), '')), ux.id::text) AS kx,
        coalesce(lower(nullif(trim(uy.contact), '')), uy.id::text) AS ky
      FROM tagged tg JOIN users ux ON ux.id = tg.x JOIN users uy ON uy.id = tg.y
      WHERE abs(extract(epoch FROM ux.created_at - uy.created_at)) >= ${MADE_TOGETHER_SEC}),
    people AS (
      SELECT least(kx, ky), greatest(kx, ky), max(n) AS n, bool_or(mutual) AS mutual
      FROM keyed WHERE kx <> ky GROUP BY 1, 2),
    decoys AS (
      SELECT count(*) AS tries FROM sc WHERE decoy),
    -- The fake cards get the same people rule, so the two sides stay comparable.
    decoy_hi AS (
      SELECT count(DISTINCT (least(k.kx, k.ky), greatest(k.kx, k.ky))) AS hi
      FROM sc
      JOIN users ux ON ux.id = sc.a JOIN users uy ON uy.id = sc.b
      CROSS JOIN LATERAL (SELECT
        coalesce(lower(nullif(trim(ux.contact), '')), ux.id::text) AS kx,
        coalesce(lower(nullif(trim(uy.contact), '')), uy.id::text) AS ky) k
      WHERE sc.decoy AND sc.n >= 8 AND k.kx <> k.ky
        AND abs(extract(epoch FROM ux.created_at - uy.created_at)) >= ${MADE_TOGETHER_SEC})
    SELECT
      (SELECT count(*) FROM people WHERE n >= ${PROOF_TOP}) AS pairs9,
      (SELECT count(*) FROM people WHERE n = 8) AS pairs8,
      (SELECT count(*) FROM people WHERE n = 7) AS pairs7,
      (SELECT count(*) FROM people WHERE n >= ${PROOF_TOP} AND mutual) AS both9,
      (SELECT count(*) FROM people WHERE n = 8 AND mutual) AS both8,
      (SELECT count(*) FROM people WHERE n = 7 AND mutual) AS both7,
      decoys.tries AS decoy_tries,
      decoy_hi.hi AS decoy8plus
    FROM decoys, decoy_hi`;
  return {
    pairs9: Number(row.pairs9),
    pairs8: Number(row.pairs8),
    pairs7: Number(row.pairs7),
    both9: Number(row.both9),
    both8: Number(row.both8),
    both7: Number(row.both7),
    decoyTries: Number(row.decoy_tries),
    decoy8plus: Number(row.decoy8plus),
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
