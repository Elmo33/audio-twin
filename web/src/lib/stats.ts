import "server-only";
import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { countCousinPairs, countNewCards, countPerfectPairs, countSearchers } from "./data";
import postgres from "postgres";
import { DB_OPTIONS, sql } from "./db";
import { MADE_TOGETHER_SEC, MIN_FIT_FIELDS, RADIUS_KM, isPerfect, scoreMatch } from "./match";
import type { Profile } from "./types";
import { countMusicConfirmed } from "./music-check";

export type MatchStats = {
  /** people with a card right now */
  searchers: number;
  /** perfect pairs that have both confirmed, ever (the home page counter; outlives deleted cards) */
  met: number;
  /** perfect pairs on the site right now where at least one of the two hasn't confirmed */
  waiting: number;
  /** twin pairs on the site right now, met or not */
  perfectNow: number;
  /** of those, perfect twins: each card describes the other (see MatchResult.perfect) */
  perfectTwins: number;
  /** pairs who became audio cousins, ever */
  cousins: number;
  /** pairs where someone picked the card's artists and song blind (lib/music-check.ts); absent in older stored stats */
  musicConfirmed?: number;
  /** cards saved in the last hour, as of when the stats were computed */
  newLastHour: number;
};

// The same loose artist comparison norm() makes in match.ts, done in SQL so the database can pair up
// cards by it: accents, brackets, "feat. …", spaces and punctuation don't count. It only picks which
// pairs get scored; scoreMatch then decides, exactly as on the match page.
const ARTIST = (col: string) => `
  regexp_replace(regexp_replace(lower(unaccent(regexp_replace(p.${col}, '\\(.*?\\)|\\[.*?\\]', '', 'g'))),
    '\\m(feat|ft|featuring)\\M.*$', ''), '[[:space:][:punct:]]+', '', 'g')`;

/** compareProfile's `fits` (match.ts) for card `c` against person `s`, without the distance: see findPerfectPairs. */
const FITS = (c: string, s: string) => `(
  (${c}.age IS NULL OR ${s}.age IS NULL OR abs(${c}.age - ${s}.age) <= 1)
  AND (${c}.star_sign IS NULL OR ${s}.star_sign IS NULL OR ${c}.star_sign = ${s}.star_sign)
  AND (${c}.joined_year IS NULL OR ${s}.joined_year IS NULL OR ${c}.joined_year = ${s}.joined_year)
  AND (${c}.joined_month IS NULL OR ${s}.joined_month IS NULL OR ${c}.joined_month = ${s}.joined_month)
  AND (${c}.age IS NOT NULL AND ${s}.age IS NOT NULL)::int + (${c}.star_sign IS NOT NULL AND ${s}.star_sign IS NOT NULL)::int
    + (${c}.joined_year IS NOT NULL AND ${s}.joined_year IS NOT NULL)::int
    + (${c}.joined_month IS NOT NULL AND ${s}.joined_month IS NOT NULL)::int >= ${MIN_FIT_FIELDS}
)`;

/**
 * Pairs on the site that are twins right now (see isPerfect), with whether each has
 * confirmed. Scoring every pair of cards is out of reach, so only two kinds of pair are scored:
 * - cards naming the same two top artists (with either card's location in range), the pairs this
 *   counted before twins were known to be mostly one-way, so nothing it found then is dropped;
 * - pairs where at least one person has already answered the other, which is how a one-way twin
 *   with different artists on the two cards shows up.
 * A perfect one-way pair that nobody has answered yet and whose artists differ isn't counted until
 * one of them does. Bounded by a statement timeout, so a slow run fails quietly instead of tying up
 * the database.
 *
 * It scans every card (about 8 s at 425k cards, Dec 2026), so it never runs in a page render: the
 * stats cron stores its result (saveMatchStats) and the notify cron calls it with a longer budget.
 * Pass a client whose query_timeout is at least `timeoutSec` (see longClient).
 */
export async function findPerfectPairs(
  db: postgres.Sql = sql,
  timeoutSec = 20,
): Promise<{ a: string; b: string; aKey: string; bKey: string; met: boolean; twoWay: boolean; madeTogether: boolean }[]> {
  const rows = await db.begin(async (tx) => {
    await tx`SELECT set_config('statement_timeout', ${`${timeoutSec}s`}, true)`;
    return tx<
      {
        a: string;
        b: string;
        a_key: string;
        b_key: string;
        a_twin: Profile;
        a_me: Profile;
        b_twin: Profile;
        b_me: Profile;
        d_mine: number;
        d_theirs: number;
        met: boolean;
        made_together: boolean;
      }[]
    >`
      WITH twin AS MATERIALIZED (
        SELECT p.user_id,
          least(x.a, x.b) || '|' || greatest(x.a, x.b) AS akey
        FROM profiles p
        CROSS JOIN LATERAL (SELECT ${tx.unsafe(ARTIST("artist_a"))} AS a, ${tx.unsafe(ARTIST("artist_b"))} AS b) x
        WHERE p.kind = 'twin' AND x.a <> '' AND x.b <> ''
      ), pairs AS (
        SELECT at.user_id AS a, bt.user_id AS b FROM twin at JOIN twin bt ON bt.akey = at.akey AND bt.user_id > at.user_id
        UNION
        SELECT least(from_user, to_user), greatest(from_user, to_user) FROM confirmations
      )
      SELECT pr.a, pr.b,
        coalesce(lower(nullif(trim(ua.contact), '')), pr.a::text) AS a_key,
        coalesce(lower(nullif(trim(ub.contact), '')), pr.b::text) AS b_key,
        jsonb_strip_nulls(to_jsonb(at) - 'user_id' - 'kind' - 'city_id') AS a_twin,
        jsonb_strip_nulls(to_jsonb(bt) - 'user_id' - 'kind' - 'city_id') AS b_twin,
        -- where each person lives, for Spotify's different-country rule in scoreMatch
        jsonb_strip_nulls(to_jsonb(am) - 'user_id' - 'kind' - 'city_id')
          || jsonb_build_object('city', jsonb_build_object('id', c_am.id, 'name', c_am.name, 'country', c_am.country)) AS a_me,
        jsonb_strip_nulls(to_jsonb(bm) - 'user_id' - 'kind' - 'city_id')
          || jsonb_build_object('city', jsonb_build_object('id', c_bm.id, 'name', c_bm.name, 'country', c_bm.country)) AS b_me,
        d.mine AS d_mine, d.theirs AS d_theirs,
        EXISTS (SELECT 1 FROM confirmed_pairs cp WHERE cp.user_a = pr.a AND cp.user_b = pr.b) AS met,
        abs(extract(epoch FROM ua.created_at - ub.created_at)) < ${MADE_TOGETHER_SEC} AS made_together
      FROM pairs pr
      JOIN users ua ON ua.id = pr.a
      JOIN users ub ON ub.id = pr.b
      JOIN profiles at ON at.user_id = pr.a AND at.kind = 'twin'
      JOIN profiles bt ON bt.user_id = pr.b AND bt.kind = 'twin'
      JOIN profiles am ON am.user_id = pr.a AND am.kind = 'me'
      JOIN profiles bm ON bm.user_id = pr.b AND bm.kind = 'me'
      JOIN cities c_at ON c_at.id = at.city_id
      JOIN cities c_bt ON c_bt.id = bt.city_id
      JOIN cities c_am ON c_am.id = am.city_id
      JOIN cities c_bm ON c_bm.id = bm.city_id
      -- distances as in computeCandidates: a same-named city in the same country counts as 0
      CROSS JOIN LATERAL (SELECT
        CASE WHEN lower(c_at.name) = lower(c_bm.name) AND c_at.country = c_bm.country THEN 0
             ELSE ST_Distance(c_at.geog, c_bm.geog) / 1000 END AS mine,
        CASE WHEN lower(c_bt.name) = lower(c_am.name) AND c_bt.country = c_am.country THEN 0
             ELSE ST_Distance(c_bt.geog, c_am.geog) / 1000 END AS theirs
      ) d
      -- Only pairs where a card can "fit" the other person are sent to the app: the same test as
      -- compareProfile's fits in match.ts (in range, at least MIN_FIT_FIELDS of age, star sign, joined
      -- year and month compared, none of them disagreeing). isPerfect needs a fit, so nothing it would
      -- keep is dropped; it just stops four full cards per non-fitting pair leaving the database on
      -- every run (half the rows and bytes, 6 Dec 2026).
      WHERE (
        (d.mine <= ${RADIUS_KM} AND ${tx.unsafe(FITS("at", "bm"))})
        OR (d.theirs <= ${RADIUS_KM} AND ${tx.unsafe(FITS("bt", "am"))})
      )
        -- a pair where either said "no, that's not my twin" isn't twins waiting on a yes
        AND NOT EXISTS (
          SELECT 1 FROM dismissals ds
          WHERE (ds.from_user = pr.a AND ds.to_user = pr.b) OR (ds.from_user = pr.b AND ds.to_user = pr.a))`;
  });
  return rows
    .map((r) => ({ r, result: scoreMatch(r.a_twin, r.a_me, r.b_twin, r.b_me, r.d_mine, r.d_theirs) }))
    .filter(({ result }) => isPerfect(result))
    .map(({ r, result }) => ({
      a: r.a, b: r.b, aKey: r.a_key, bKey: r.b_key, met: r.met, twoWay: result.perfect, madeTogether: r.made_together,
    }));
}

/**
 * The pairs as pairs of people for the public counts: accounts with the same contact are one person
 * (people re-submit their card, and some fill in both sides of a pair), so a pair of one person's own
 * accounts is dropped and repeats of the same two people count once (met / two-way if any of them is).
 * The notify cron keeps using the raw pairs: each account still gets its own email.
 */
export function pairsOfPeople<T extends { aKey: string; bKey: string; met: boolean; twoWay: boolean }>(pairs: T[]) {
  const byPeople = new Map<string, { met: boolean; twoWay: boolean }>();
  for (const p of pairs) {
    if (p.aKey === p.bKey) continue;
    const key = p.aKey < p.bKey ? `${p.aKey}\n${p.bKey}` : `${p.bKey}\n${p.aKey}`;
    const seen = byPeople.get(key);
    byPeople.set(key, { met: !!seen?.met || p.met, twoWay: !!seen?.twoWay || p.twoWay });
  }
  return [...byPeople.values()];
}

export async function computeMatchStats(db: postgres.Sql = sql, timeoutSec = 20): Promise<MatchStats> {
  const [searchers, met, cousins, newLastHour, musicConfirmed, rawPairs] = await Promise.all([
    countSearchers(),
    countPerfectPairs(),
    countCousinPairs(),
    countNewCards(),
    countMusicConfirmed(),
    findPerfectPairs(db, timeoutSec),
  ]);
  // Public counts leave out pairs made together (MADE_TOGETHER_SEC in match.ts). The notify cron
  // still emails them: they may be real twins who found each other elsewhere.
  const pairs = pairsOfPeople(rawPairs.filter((p) => !p.madeTogether));
  return {
    searchers,
    met,
    waiting: pairs.filter((p) => !p.met).length,
    perfectNow: pairs.length,
    perfectTwins: pairs.filter((p) => p.twoWay).length,
    cousins,
    musicConfirmed,
    newLastHour,
  };
}

/**
 * A one-connection client for the crons, whose queries may run longer than the app's 20 s
 * query_timeout. End it when done.
 */
export function longClient(timeoutSec: number): postgres.Sql {
  return postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", {
    ...DB_OPTIONS,
    max: 1,
    query_timeout: timeoutSec + 5,
  });
}

/** How long the stats cron lets the pairs search run. Its function may run for 300 s. */
export const STATS_TIMEOUT_SEC = 180;

/**
 * Recomputes the stats and stores them (site_stats), then has the pages pick them up. Run by the
 * stats cron every 2 hours, so a page view never waits on findPerfectPairs. Each run sent about
 * 48 MB of card pairs out of the database (6 Dec 2026) before findPerfectPairs filtered in SQL.
 */
export async function saveMatchStats(): Promise<MatchStats> {
  const db = longClient(STATS_TIMEOUT_SEC);
  try {
    const stats = await computeMatchStats(db, STATS_TIMEOUT_SEC);
    await sql`
      INSERT INTO site_stats (id, stats, computed_at) VALUES (1, ${sql.json(stats)}, now())
      ON CONFLICT (id) DO UPDATE SET stats = EXCLUDED.stats, computed_at = EXCLUDED.computed_at`;
    revalidateTag("match-stats", { expire: 0 });
    return stats;
  } finally {
    await db.end({ timeout: 5 });
  }
}

/**
 * The stats the cron last stored, shared by every page and instance through the cache. Null if
 * there are none yet or they can't be read: the pages then fall back to text without numbers.
 */
export async function getMatchStats(): Promise<MatchStats | null> {
  try {
    return await cachedStats();
  } catch (err) {
    // Next.js interrupts pending work when a prerender ends; that isn't a failure, so let it through.
    unstable_rethrow(err);
    console.error("match stats failed", err);
    return null;
  }
}

// One indexed row, so a cache miss (or a build's prerender) costs milliseconds, not a full scan.
async function cachedStats(): Promise<MatchStats | null> {
  "use cache: remote";
  cacheTag("match-stats");
  cacheLife({ stale: 60, revalidate: 600, expire: 3600 });
  const [row] = await sql<{ stats: MatchStats }[]>`SELECT stats FROM site_stats WHERE id = 1`;
  return row?.stats ?? null;
}

/** Perfect pairs found so far: those who met (including any who since deleted their cards) plus those still waiting. */
export const perfectFound = (stats: MatchStats) => stats.met + stats.waiting;
