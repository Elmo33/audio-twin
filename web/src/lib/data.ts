import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cacheLife, cacheTag, revalidateTag, updateTag } from "next/cache";
import { cookies } from "next/headers";
import type postgres from "postgres";
import { sql } from "./db";
import { MADE_TOGETHER_SEC, RADIUS_KM, isPerfect, scoreMatch, type MatchResult } from "./match";
import type { Profile } from "./types";
import { MIN_AGE, ageOk } from "./validate";
import type { Policy } from "./policy-version";
import type { ConfirmKind } from "./pairs";

export const SESSION_COOKIE = "twin_token";
export { SESSION_FLAG as SESSION_FLAG_COOKIE } from "./session-flag";

export type User = {
  id: string;
  alias: string;
  contact: string | null;
  is_adult: boolean;
  /** the privacy policy the card follows (lib/policy.ts) */
  policy: Policy;
  token: string;
};

export type Candidate = {
  id: string;
  alias: string;
  twin: Profile;
  me: Profile;
  result: MatchResult;
};

const PROFILE_COLS = sql`
  p.age, p.star_sign, p.listens, p.joined_month, p.joined_year,
  p.artist_a, p.artist_b, p.genre, p.song, p.song_artist, p.play_threshold,
  p.shared_artists, p.shared_songs, p.listening_age,
  p.gifted_song, p.gifted_artist, p.gifted_plays,
  CASE WHEN c.id IS NULL THEN NULL
       ELSE json_build_object('id', c.id, 'name', c.name, 'country', c.country, 'region', (SELECT region FROM city_regions r WHERE r.id = c.id)) END AS city
`;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const user = await userForToken(token);
  return user ? { ...user, token } : null;
}

/**
 * The card a sign-in token belongs to: the card's own token, or an extra one from a match email
 * (the sessions table). Both work the same everywhere, including as a private link.
 */
export async function userForToken(token: string) {
  const hash = hashToken(token);
  const [user] = await sql<Omit<User, "token">[]>`
    SELECT id, alias, contact, is_adult, policy FROM users WHERE token_hash = ${hash}
    UNION ALL
    SELECT u.id, u.alias, u.contact, u.is_adult, u.policy FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${hash} AND (s.expires_at IS NULL OR s.expires_at > now())
    LIMIT 1`;
  return user ?? null;
}

/**
 * For a sign-in link (/r/<token>): the token the browser should keep as its session cookie, or null
 * if the link doesn't sign in to anything. A match email's token expires, so the browser gets a fresh
 * session of its own instead; any other token (the card's own private link) is kept as it is.
 */
export async function sessionTokenForLink(token: string): Promise<string | null> {
  const row = await linkOwner(token);
  if (!row) return null;
  if (!row.expires) return token;
  const fresh = randomBytes(24).toString("base64url");
  await sql`INSERT INTO sessions (token_hash, user_id) VALUES (${hashToken(fresh)}, ${row.user_id})`;
  return fresh;
}

/** The card a sign-in link opens, and whether the link's token expires (a match email's). Read-only. */
export async function linkOwner(token: string): Promise<{ user_id: string; expires: boolean } | null> {
  const hash = hashToken(token);
  const [row] = await sql<{ user_id: string; expires: boolean }[]>`
    SELECT id AS user_id, false AS expires FROM users WHERE token_hash = ${hash}
    UNION ALL
    SELECT user_id, true AS expires FROM sessions
    WHERE token_hash = ${hash} AND expires_at IS NOT NULL AND expires_at > now()
    UNION ALL
    SELECT user_id, false AS expires FROM sessions WHERE token_hash = ${hash} AND expires_at IS NULL
    LIMIT 1`;
  return row ?? null;
}

/**
 * Fixed-window counter in Postgres, so it holds across serverless instances. Counts one hit and
 * says whether that went over the limit. Pass a transaction to have the hit undone if it rolls back.
 */
export async function rateLimited(
  db: postgres.Sql | postgres.TransactionSql,
  key: string,
  limit: number,
  windowSec: number,
): Promise<boolean> {
  const [{ count }] = await db<{ count: number }[]>`
    INSERT INTO rate_limits (key, window_start, count)
    VALUES (${key}, now(), 1)
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.window_start < now() - make_interval(secs => ${windowSec})
                   THEN 1 ELSE rate_limits.count + 1 END,
      window_start = CASE WHEN rate_limits.window_start < now() - make_interval(secs => ${windowSec})
                          THEN now() ELSE rate_limits.window_start END
    RETURNING count`;
  return count > limit;
}

/** Read-only: whether `key` has already used up its limit in the current window. Takes no lock. */
export async function atLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
  const [row] = await sql`
    SELECT 1 FROM rate_limits
    WHERE key = ${key} AND count >= ${limit} AND window_start >= now() - make_interval(secs => ${windowSec})`;
  return row !== undefined;
}

/**
 * A card whose own age or twin's age is under MIN_AGE is left out of matching both ways: it gets no
 * matches and shows up in nobody's. Spotify gives Audio Twins only to people 18+, so such a card can't
 * be real. The rows are kept, and fixing the age on the form brings the card back.
 */
export const hiddenForAge = (p: { twin: Profile; me: Profile }) => !ageOk(p.me.age) || !ageOk(p.twin.age);

export async function getProfiles(userId: string): Promise<{ twin: Profile; me: Profile } | null> {
  const rows = await sql<(Profile & { kind: "twin" | "me" })[]>`
    SELECT p.kind, ${PROFILE_COLS}
    FROM profiles p LEFT JOIN cities c ON c.id = p.city_id
    WHERE p.user_id = ${userId}`;
  const twin = rows.find((r) => r.kind === "twin");
  const me = rows.find((r) => r.kind === "me");
  return twin && me ? { twin, me } : null;
}

// Match lists are cached per user in Vercel's Runtime Cache, shared across function instances, so
// /matches and every /matches/[id] don't each re-run the PostGIS search. Someone else's new or edited
// card shows up within CANDIDATES_LIFE.revalidate; a person's own save drops their entry at once
// (forgetCandidates). Deleted cards are filtered out on every read instead (see findCandidates).
const CANDIDATES_TAG = "candidates";
const candidatesTag = (userId: string) => `candidates:${userId}`;
// 2 hours: each recompute sends up to 2 × KEEP_PER_RANKING full cards out of the database (about
// 85 KB), the biggest share of its transfer out once launch traffic settled, and transfer out is what
// the database bill is made of. New cards now arrive at under a thousand an hour, so a list two hours
// old misses little; match emails don't read this cache.
const CANDIDATES_LIFE = { stale: 60, revalidate: 7200, expire: 28800 };

/** After a person saves their card: their own list is recomputed on the next read. */
export function forgetCandidates(userId: string) {
  revalidateTag(candidatesTag(userId), { expire: 0 });
}

/**
 * From a server action, after a change the person should see on the very next page (hiding someone,
 * or bringing them back): unlike revalidateTag, the next read waits for the fresh list instead of
 * serving the cached one once more. Server actions only.
 */
export function refreshCandidates(userId: string) {
  updateTag(candidatesTag(userId));
}

/**
 * The cached list, minus anyone who deleted their card since it was cached. Deletions used to drop
 * every cached list instead, but they come every few seconds at launch traffic, which kept the cache
 * empty and re-ran the search on nearly every page view. The check runs on every page view, so only
 * the deleted ids come back (usually none), not every id that's still there.
 */
export async function findCandidates(user: User): Promise<Candidate[]> {
  return withoutDeleted(await candidatesFor(user.id));
}

export async function withoutDeleted(list: Candidate[]): Promise<Candidate[]> {
  if (list.length === 0) return list;
  const gone = await sql<{ id: string }[]>`
    SELECT x.id FROM unnest(${list.map((c) => c.id)}::uuid[]) AS x(id)
    WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = x.id)`;
  if (gone.length === 0) return list;
  const ids = new Set(gone.map((r) => r.id));
  return list.filter((c) => !ids.has(c.id));
}

async function candidatesFor(userId: string): Promise<Candidate[]> {
  "use cache: remote";
  cacheTag(CANDIDATES_TAG, candidatesTag(userId));
  cacheLife(CANDIDATES_LIFE);
  return computeCandidates(userId);
}

/**
 * How many people each of the search's two rankings keeps (see the query in computeCandidates), so a
 * list holds at most twice this. Far more than anyone reads, and it keeps the cost of loading and
 * scoring full cards the same in a city with a hundred people as in one with a hundred thousand.
 */
export const KEEP_PER_RANKING = 150;

/**
 * The live search, never cached. Anything that is counted or can't be undone (the perfect-match
 * counter) must use this, not findCandidates: the cached list can be minutes old, and the other
 * person's edits don't clear it.
 */
export async function computeCandidates(userId: string): Promise<Candidate[]> {
  const mine = await getProfiles(userId);
  if (!mine || hiddenForAge(mine)) return [];

  const rows = await sql<
    {
      id: string;
      alias: string;
      twin: Profile;
      me: Profile;
      d_mine: number | null;
      d_theirs: number | null;
    }[]
  >`
    WITH mt AS (
      SELECT c.geog, lower(c.name) AS name, c.country,
        p.age, p.star_sign, p.listens, p.joined_month, p.joined_year, p.artist_a, p.artist_b,
        p.shared_artists, p.listening_age, p.play_threshold
      FROM profiles p JOIN cities c ON c.id = p.city_id
      WHERE p.user_id = ${userId} AND p.kind = 'twin'
    ), mm AS (
      SELECT c.geog, lower(c.name) AS name, c.country,
        p.age, p.star_sign, p.listens, p.joined_month, p.joined_year
      FROM profiles p JOIN cities c ON c.id = p.city_id
      WHERE p.user_id = ${userId} AND p.kind = 'me'
    ), my AS (
      SELECT
        (SELECT geog FROM mt) AS twin_geog, (SELECT name FROM mt) AS twin_name, (SELECT country FROM mt) AS twin_country,
        (SELECT geog FROM mm) AS me_geog, (SELECT name FROM mm) AS me_name, (SELECT country FROM mm) AS me_country
    ),
    -- Narrow to candidates through the cities indexes first. Scoring every user is what ran
    -- the database out of memory.
    near_twin AS (
      SELECT c.id FROM cities c, mt
      WHERE ST_DWithin(c.geog, mt.geog, ${RADIUS_KM * 1000}) OR (lower(c.name) = mt.name AND c.country = mt.country)
    ), near_me AS (
      SELECT c.id FROM cities c, mm
      WHERE ST_DWithin(c.geog, mm.geog, ${RADIUS_KM * 1000}) OR (lower(c.name) = mm.name AND c.country = mm.country)
    ),
    -- Everyone in range is ranked before any cut, so a busy city can't push a real twin out. The
    -- ranking reads only profiles_match_idx and the artist indexes, never the rows themselves, and
    -- uses the weights in match.ts: agree adds, conflict subtracts, blank is skipped, and a bonus
    -- field (listening time, play count, artists) only adds. As in scoreMatch, a card that doesn't
    -- describe the other person isn't held against them: the better of the two cards counts, or both
    -- when both look right. It only picks who gets loaded. scoreMatch still decides what is shown.
    by_my_card AS (  -- my card against what they say about themselves
      SELECT p.user_id,
        CASE WHEN p.age IS NULL OR mt.age IS NULL THEN 0 WHEN abs(p.age - mt.age) <= 1 THEN 4 ELSE -4 END
        + CASE WHEN p.star_sign IS NULL OR mt.star_sign IS NULL THEN 0 WHEN p.star_sign = mt.star_sign THEN 4 ELSE -4 END
        + CASE WHEN p.joined_year IS NULL OR mt.joined_year IS NULL THEN 0 WHEN p.joined_year = mt.joined_year THEN 3 ELSE -3 END
        + CASE WHEN p.joined_month IS NULL OR mt.joined_month IS NULL THEN 0 WHEN p.joined_month = mt.joined_month THEN 2 ELSE -2 END
        + CASE WHEN p.listens IS NULL OR mt.listens IS NULL THEN 0 WHEN p.listens = mt.listens THEN 1 ELSE 0 END AS score
      FROM profiles p, mt
      WHERE p.kind = 'me' AND p.city_id IN (SELECT id FROM near_twin)
    ), by_their_card AS (  -- their card against what I say about myself (dir), and against my card's numbers (conn)
      SELECT p.user_id,
        CASE WHEN p.age IS NULL OR mm.age IS NULL THEN 0 WHEN abs(p.age - mm.age) <= 1 THEN 4 ELSE -4 END
        + CASE WHEN p.star_sign IS NULL OR mm.star_sign IS NULL THEN 0 WHEN p.star_sign = mm.star_sign THEN 4 ELSE -4 END
        + CASE WHEN p.joined_year IS NULL OR mm.joined_year IS NULL THEN 0 WHEN p.joined_year = mm.joined_year THEN 3 ELSE -3 END
        + CASE WHEN p.joined_month IS NULL OR mm.joined_month IS NULL THEN 0 WHEN p.joined_month = mm.joined_month THEN 2 ELSE -2 END
        + CASE WHEN p.listens IS NULL OR mm.listens IS NULL THEN 0 WHEN p.listens = mm.listens THEN 1 ELSE 0 END AS dir,
        CASE WHEN p.shared_artists IS NULL OR mt.shared_artists IS NULL THEN 0 WHEN p.shared_artists = mt.shared_artists THEN 6 ELSE -6 END
        + CASE WHEN p.listening_age IS NULL OR mt.listening_age IS NULL THEN 0 WHEN p.listening_age = mt.listening_age THEN 2 ELSE -2 END
        + CASE WHEN p.play_threshold IS NULL OR mt.play_threshold IS NULL THEN 0 WHEN p.play_threshold = mt.play_threshold THEN 2 ELSE 0 END AS conn
      FROM profiles p, mm, mt
      WHERE p.kind = 'twin' AND p.city_id IN (SELECT id FROM near_me)
    ), my_artists AS (
      SELECT DISTINCT k FROM mt, LATERAL (VALUES (artist_key(mt.artist_a)), (artist_key(mt.artist_b))) v(k)
      WHERE k <> ''
    ), same_artists AS (  -- cards anywhere that name one or both of my card's artists
      -- A card has at most one row per branch. Two rows with the same key are one artist named
      -- twice, which shares one artist with my card, not two. The key is taken from my side so
      -- both branches stay index-only scans.
      SELECT user_id, CASE WHEN count(*) = 2 AND min(k) <> max(k) THEN 2 ELSE 1 END AS hits FROM (
        SELECT m.k, p.user_id FROM my_artists m JOIN profiles p ON p.kind = 'twin' AND artist_key(p.artist_a) = m.k
        UNION ALL
        SELECT m.k, p.user_id FROM my_artists m JOIN profiles p ON p.kind = 'twin' AND artist_key(p.artist_b) = m.k
      ) x GROUP BY user_id
    ), ranked AS (
      SELECT user_id,
        -- both cards when both look right, else the better one (greatest skips a missing side)
        CASE WHEN a.score > 0 AND b.dir > 0 THEN a.score + b.dir ELSE coalesce(greatest(a.score, b.dir), 0) END
          + coalesce(b.conn, 0) AS fields,
        -- as in compareConnection: artists only add, 8 for both and 4 for one
        CASE coalesce(s.hits, 0) WHEN 0 THEN 0 WHEN 1 THEN 4 ELSE 8 END AS artists
      FROM by_my_card a FULL JOIN by_their_card b USING (user_id) LEFT JOIN same_artists s USING (user_id)
      WHERE user_id <> ${userId}
        -- people I said aren't my twin, left out before the cut so their place goes to someone else
        AND user_id NOT IN (SELECT to_user FROM dismissals WHERE from_user = ${userId})
    ), cand AS (
      (SELECT user_id FROM ranked ORDER BY fields + artists DESC, user_id LIMIT ${KEEP_PER_RANKING})
      UNION
      -- A twin whose card names other artists (most real twins: Spotify's matches are mostly one-way) ranks
      -- below everyone who shares one by chance, so the other fields get a ranking of their own.
      (SELECT user_id FROM ranked ORDER BY fields DESC, user_id LIMIT ${KEEP_PER_RANKING})
    )
    -- Blank fields are left out rather than sent as nulls: most cards fill in a few of ~20 columns,
    -- so the names of empty ones were most of each row's bytes. A missing field reads as blank
    -- everywhere (scoring checks != null and truthiness).
    SELECT u.id, u.alias,
      jsonb_strip_nulls(to_jsonb(bt) - 'user_id' - 'kind' - 'city_id')
        || jsonb_build_object('city', jsonb_build_object('id', ct.id, 'name', ct.name, 'country', ct.country)) AS twin,
      jsonb_strip_nulls(to_jsonb(bm) - 'user_id' - 'kind' - 'city_id')
        || jsonb_build_object('city', jsonb_build_object('id', cm.id, 'name', cm.name, 'country', cm.country)) AS me,
      d.mine AS d_mine,
      d.theirs AS d_theirs
    FROM my, users u
    JOIN profiles bt ON bt.user_id = u.id AND bt.kind = 'twin'
    JOIN profiles bm ON bm.user_id = u.id AND bm.kind = 'me'
    JOIN cities ct ON ct.id = bt.city_id
    JOIN cities cm ON cm.id = bm.city_id
    -- Cards show only the city name, so a same-named city in the same country counts as a hit:
    -- the card filler can't know which Springfield their twin lives in.
    CROSS JOIN LATERAL (SELECT
      CASE WHEN my.twin_name = lower(cm.name) AND my.twin_country = cm.country THEN 0
        ELSE ST_Distance(my.twin_geog, cm.geog) / 1000 END AS mine,
      CASE WHEN lower(ct.name) = my.me_name AND ct.country = my.me_country THEN 0
        ELSE ST_Distance(ct.geog, my.me_geog) / 1000 END AS theirs
    ) d
    WHERE u.id IN (SELECT user_id FROM cand)
      AND (d.mine <= ${RADIUS_KM} OR d.theirs <= ${RADIUS_KM})
      -- cards under the age minimum are kept but left out of matching (see hiddenForAge)
      AND (bm.age IS NULL OR bm.age >= ${MIN_AGE}) AND (bt.age IS NULL OR bt.age >= ${MIN_AGE})`;

  return rows
    .map((r) => ({
      id: r.id,
      alias: r.alias,
      twin: r.twin,
      me: r.me,
      result: scoreMatch(mine.twin, mine.me, r.twin, r.me, r.d_mine, r.d_theirs),
    }))
    .filter((c) => c.result.score > 0)
    .sort(
      (a, b) =>
        Number(b.result.perfect) - Number(a.result.perfect) ||
        Number(b.result.strong) - Number(a.result.strong) ||
        b.result.score - a.result.score ||
        b.result.compared - a.result.compared ||
        // the query returns rows in no set order: without this, ties would reshuffle between visits
        (a.id < b.id ? -1 : 1),
    );
}

/**
 * Scores one pair from fresh data, exactly as computeCandidates scores each person it loads, without
 * running the whole search. Null when either side has no card. Distances use the same same-named-city
 * rule as the search; a missing city leaves the distance null, which is out of range.
 */
export async function scorePair(userId: string, otherId: string): Promise<MatchResult | null> {
  const [mine, theirs, [d]] = await Promise.all([
    getProfiles(userId),
    getProfiles(otherId),
    sql<{ d_mine: number | null; d_theirs: number | null }[]>`
      SELECT
        (SELECT CASE WHEN lower(a.name) = lower(b.name) AND a.country = b.country THEN 0
                     ELSE ST_Distance(a.geog, b.geog) / 1000 END
         FROM profiles pa JOIN cities a ON a.id = pa.city_id, profiles pb JOIN cities b ON b.id = pb.city_id
         WHERE pa.user_id = ${userId} AND pa.kind = 'twin' AND pb.user_id = ${otherId} AND pb.kind = 'me') AS d_mine,
        (SELECT CASE WHEN lower(a.name) = lower(b.name) AND a.country = b.country THEN 0
                     ELSE ST_Distance(a.geog, b.geog) / 1000 END
         FROM profiles pa JOIN cities a ON a.id = pa.city_id, profiles pb JOIN cities b ON b.id = pb.city_id
         WHERE pa.user_id = ${otherId} AND pa.kind = 'twin' AND pb.user_id = ${userId} AND pb.kind = 'me') AS d_theirs`,
  ]);
  if (!mine || !theirs) return null;
  return scoreMatch(mine.twin, mine.me, theirs.twin, theirs.me, d?.d_mine ?? null, d?.d_theirs ?? null);
}

/**
 * Whether `otherId` is a perfect match for `user` (see isPerfect in match.ts): every field both sides
 * filled in agrees in both directions, and the connection screen is strong enough to count. Scores
 * just this pair from fresh data, not the cached list. It used to re-run the whole candidate search,
 * which could fail under load or leave the pair out of a crowded city's capped list, and either way
 * the pair was silently counted as not perfect.
 * Best effort: if scoring fails the pair isn't counted as perfect, and confirming still works. The
 * failure is logged so a gap in the counter can be traced. No automatic retry (see retry.ts).
 */
export async function isPerfectMatch(user: User, otherId: string): Promise<boolean> {
  try {
    const [result, [gap]] = await Promise.all([
      scorePair(user.id, otherId),
      sql<{ together: boolean }[]>`
        SELECT abs(extract(epoch FROM a.created_at - b.created_at)) < ${MADE_TOGETHER_SEC} AS together
        FROM users a, users b WHERE a.id = ${user.id} AND b.id = ${otherId}`,
    ]);
    // Cards made together aren't counted as a pair the site found (MADE_TOGETHER_SEC in match.ts).
    return result && !gap?.together ? isPerfect(result) : false;
  } catch (err) {
    console.error("perfect match check failed", err);
    return false;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * People who said yes to this person (as twin or cousin) and are still waiting on their answer: the
 * same people a match email counts (waitingOn in notify.ts), so the email's button always lands on a
 * page that shows them. Matching is mostly one-way, so they're often not in this person's own list.
 * Cards under the age minimum stay out, as in the search. Newest first.
 */
export async function waitingOnMe(user: User): Promise<{ id: string; alias: string; kind: ConfirmKind }[]> {
  return sql<{ id: string; alias: string; kind: ConfirmKind }[]>`
    SELECT u.id, u.alias, c.kind
    FROM confirmations c JOIN users u ON u.id = c.from_user
    WHERE c.to_user = ${user.id}
      AND NOT EXISTS (SELECT 1 FROM confirmations r WHERE r.from_user = c.to_user AND r.to_user = c.from_user)
      AND NOT EXISTS (SELECT 1 FROM dismissals d WHERE d.from_user = c.to_user AND d.to_user = c.from_user)
      AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = u.id AND p.age < ${MIN_AGE})
    ORDER BY c.created_at DESC
    LIMIT 50`;
}

/**
 * One match for the match page: from this person's list, or, when they aren't in it, anyone who has
 * said yes to them or been said yes to by them. Without that second case, someone who picked you
 * from their own list (most matches are one-way) led to a 404, and so did the button in the email
 * telling you about them. Scored from fresh data with scorePair. Null for anyone else, for someone
 * this person hid, and for cards under the age minimum.
 */
export async function candidateFor(user: User, otherId: string): Promise<Candidate | null> {
  if (!UUID.test(otherId) || otherId === user.id) return null;
  const listed = (await findCandidates(user)).find((c) => c.id === otherId);
  if (listed) return listed;
  const [{ iConfirmed, theyConfirmed }, [hid], mine, theirs, other] = await Promise.all([
    getConfirmations(user.id, otherId),
    sql`SELECT 1 FROM dismissals WHERE from_user = ${user.id} AND to_user = ${otherId}`,
    getProfiles(user.id),
    getProfiles(otherId),
    getUserById(otherId),
  ]);
  if (!(iConfirmed || theyConfirmed) || hid || !mine || !theirs || !other) return null;
  if (hiddenForAge(mine) || hiddenForAge(theirs)) return null;
  const result = await scorePair(user.id, otherId);
  return result && { id: otherId, alias: other.alias, twin: theirs.twin, me: theirs.me, result };
}

/** Who has said yes to whom, and how: "twin" or "cousin" (see confirmPair). Null where nobody has. */
export async function getConfirmations(me: string, other: string) {
  const rows = await sql<{ from_user: string; kind: "twin" | "cousin" }[]>`
    SELECT from_user, kind FROM confirmations
    WHERE (from_user = ${me} AND to_user = ${other}) OR (from_user = ${other} AND to_user = ${me})`;
  const mine = rows.find((r) => r.from_user === me)?.kind ?? null;
  const theirs = rows.find((r) => r.from_user === other)?.kind ?? null;
  return { iConfirmed: mine !== null, theyConfirmed: theirs !== null, mine, theirs };
}

/**
 * How many of this person's matches are waiting on their "yes": strong matches they haven't confirmed,
 * and anyone in their list who confirmed them first. Reads the cached list (findCandidates) plus one
 * lookup on the confirmations primary key, so it's cheap enough for the header badge.
 */
export async function countWaiting(user: User): Promise<number> {
  const list = await findCandidates(user);
  if (list.length === 0) return 0;
  const ids = sql(list.map((c) => c.id));
  const rows = await sql<{ from_user: string; to_user: string }[]>`
    SELECT from_user, to_user FROM confirmations
    WHERE (from_user = ${user.id} AND to_user IN ${ids}) OR (to_user = ${user.id} AND from_user IN ${ids})`;
  const iConfirmed = new Set(rows.filter((r) => r.from_user === user.id).map((r) => r.to_user));
  const confirmedMe = new Set(rows.filter((r) => r.to_user === user.id).map((r) => r.from_user));
  return list.filter((c) => !iConfirmed.has(c.id) && (c.result.strong || confirmedMe.has(c.id))).length;
}

export async function getUserById(id: string) {
  const [u] = await sql<{ id: string; alias: string; contact: string | null; is_adult: boolean; policy: Policy }[]>`
    SELECT id, alias, contact, is_adult, policy FROM users WHERE id = ${id}`;
  return u ?? null;
}

/** Cards saved in the last hour. Reads users_created_idx. */
export async function countNewCards(): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM users WHERE created_at > now() - interval '1 hour'`;
  return n;
}

export async function countSearchers(): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users`;
  return n;
}

/** Lifetime number of pairs who became audio cousins. Counters outlive deleted user data. */
export async function countCousinPairs(): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT coalesce(sum(count), 0)::int AS n FROM analytics_daily WHERE event = 'cousin_pair_confirmed'`;
  return n;
}

/** Lifetime number of confirmed pairs that were perfect matches. Counters outlive deleted user data. */
export async function countPerfectPairs(): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT coalesce(sum(count), 0)::int AS n FROM analytics_daily
    WHERE event IN ('perfect_pair_confirmed', 'perfect_pair_backfilled')`;
  return n;
}
