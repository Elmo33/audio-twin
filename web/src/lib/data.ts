import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { sql } from "./db";
import { RADIUS_KM, scoreMatch, type MatchResult } from "./match";
import type { Profile } from "./types";

export const SESSION_COOKIE = "twin_token";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type User = { id: string; alias: string; contact: string | null; is_adult: boolean; token: string };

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
  p.shared_artists, p.listening_age,
  p.gifted_song, p.gifted_artist, p.gifted_plays,
  CASE WHEN c.id IS NULL THEN NULL
       ELSE json_build_object('id', c.id, 'name', c.name, 'country', c.country, 'region', (SELECT region FROM city_regions r WHERE r.id = c.id)) END AS city
`;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [user] = await sql<Omit<User, "token">[]>`
    SELECT id, alias, contact, is_adult FROM users WHERE token_hash = ${hashToken(token)}`;
  return user ? { ...user, token } : null;
}

/** Fixed-window counter in Postgres, so it holds across serverless instances. */
export async function rateLimited(key: string, limit: number, windowSec: number): Promise<boolean> {
  const [{ count }] = await sql<{ count: number }[]>`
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

export async function getProfiles(userId: string): Promise<{ twin: Profile; me: Profile } | null> {
  const rows = await sql<(Profile & { kind: "twin" | "me" })[]>`
    SELECT p.kind, ${PROFILE_COLS}
    FROM profiles p LEFT JOIN cities c ON c.id = p.city_id
    WHERE p.user_id = ${userId}`;
  const twin = rows.find((r) => r.kind === "twin");
  const me = rows.find((r) => r.kind === "me");
  return twin && me ? { twin, me } : null;
}

export async function findCandidates(user: User, mineOverride?: { twin: Profile; me: Profile }): Promise<Candidate[]> {
  const mine = mineOverride ?? (await getProfiles(user.id));
  if (!mine) return [];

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
             p.age, p.star_sign, p.joined_year, p.shared_artists
      FROM profiles p JOIN cities c ON c.id = p.city_id
      WHERE p.user_id = ${user.id} AND p.kind = 'twin'
    ), mm AS (
      SELECT c.geog, lower(c.name) AS name, c.country,
             p.age, p.star_sign, p.joined_year
      FROM profiles p JOIN cities c ON c.id = p.city_id
      WHERE p.user_id = ${user.id} AND p.kind = 'me'
    ), my AS (
      SELECT
        (SELECT geog FROM mt) AS twin_geog, (SELECT name FROM mt) AS twin_name, (SELECT country FROM mt) AS twin_country,
        (SELECT age FROM mt) AS twin_age, (SELECT star_sign FROM mt) AS twin_sign,
        (SELECT joined_year FROM mt) AS twin_year, (SELECT shared_artists FROM mt) AS twin_shared,
        (SELECT geog FROM mm) AS me_geog, (SELECT name FROM mm) AS me_name, (SELECT country FROM mm) AS me_country,
        (SELECT age FROM mm) AS me_age, (SELECT star_sign FROM mm) AS me_sign, (SELECT joined_year FROM mm) AS me_year
    ),
    -- Narrow to candidates through the cities indexes first. Scoring every user is what ran
    -- the database out of memory.
    near_twin AS (
      SELECT c.id FROM cities c, mt
      WHERE ST_DWithin(c.geog, mt.geog, ${RADIUS_KM * 1000}) OR (lower(c.name) = mt.name AND c.country = mt.country)
    ), near_me AS (
      SELECT c.id FROM cities c, mm
      WHERE ST_DWithin(c.geog, mm.geog, ${RADIUS_KM * 1000}) OR (lower(c.name) = mm.name AND c.country = mm.country)
    ), cand AS (
      SELECT user_id, true AS in_mine, false AS in_theirs
      FROM profiles WHERE kind = 'me' AND city_id IN (SELECT id FROM near_twin) AND user_id <> ${user.id}
      UNION ALL
      SELECT user_id, false AS in_mine, true AS in_theirs
      FROM profiles WHERE kind = 'twin' AND city_id IN (SELECT id FROM near_me) AND user_id <> ${user.id}
    ), cand_flags AS (
      SELECT user_id, bool_or(in_mine) AS in_mine, bool_or(in_theirs) AS in_theirs
      FROM cand
      GROUP BY user_id
    ),
    -- Rank slim IDs before LIMIT 2000 so dense metros don't drop real twins, without sorting full JSONB rows.
    top_cand AS (
      SELECT cf.user_id
      FROM my, cand_flags cf
      JOIN profiles bt ON bt.user_id = cf.user_id AND bt.kind = 'twin'
      JOIN profiles bm ON bm.user_id = cf.user_id AND bm.kind = 'me'
      ORDER BY
        (cf.in_mine AND cf.in_theirs) DESC,
        (
          CASE WHEN my.twin_age IS NOT NULL AND bm.age IS NOT NULL THEN (CASE WHEN abs(my.twin_age - bm.age) <= 1 THEN 4 ELSE -4 END) ELSE 0 END +
          CASE WHEN my.twin_sign IS NOT NULL AND bm.star_sign IS NOT NULL THEN (CASE WHEN my.twin_sign = bm.star_sign THEN 4 ELSE -4 END) ELSE 0 END +
          CASE WHEN my.twin_year IS NOT NULL AND bm.joined_year IS NOT NULL THEN (CASE WHEN my.twin_year = bm.joined_year THEN 3 ELSE -3 END) ELSE 0 END +
          CASE WHEN bt.age IS NOT NULL AND my.me_age IS NOT NULL THEN (CASE WHEN abs(bt.age - my.me_age) <= 1 THEN 4 ELSE -4 END) ELSE 0 END +
          CASE WHEN bt.star_sign IS NOT NULL AND my.me_sign IS NOT NULL THEN (CASE WHEN bt.star_sign = my.me_sign THEN 4 ELSE -4 END) ELSE 0 END +
          CASE WHEN bt.joined_year IS NOT NULL AND my.me_year IS NOT NULL THEN (CASE WHEN bt.joined_year = my.me_year THEN 3 ELSE -3 END) ELSE 0 END +
          CASE WHEN my.twin_shared IS NOT NULL AND bt.shared_artists IS NOT NULL THEN (CASE WHEN my.twin_shared = bt.shared_artists THEN 6 ELSE -6 END) ELSE 0 END
        ) DESC
      LIMIT 2000
    )
    SELECT u.id, u.alias,
      to_jsonb(bt) - 'user_id' - 'kind' - 'city_id'
        || jsonb_build_object('city', jsonb_build_object('id', ct.id, 'name', ct.name, 'country', ct.country)) AS twin,
      to_jsonb(bm) - 'user_id' - 'kind' - 'city_id'
        || jsonb_build_object('city', jsonb_build_object('id', cm.id, 'name', cm.name, 'country', cm.country)) AS me,
      d.mine AS d_mine,
      d.theirs AS d_theirs
    FROM my, top_cand tc
    JOIN users u ON u.id = tc.user_id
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
    WHERE d.mine <= ${RADIUS_KM} OR d.theirs <= ${RADIUS_KM}`;

  return rows
    .map((r) => ({
      id: r.id,
      alias: r.alias,
      twin: r.twin,
      me: r.me,
      result: scoreMatch(mine.twin, mine.me, r.twin, r.me, r.d_mine, r.d_theirs),
    }))
    .filter((c) => c.result.ratio > 0)
    .sort(
      (a, b) =>
        Number(b.result.mutual) - Number(a.result.mutual) ||
        b.result.ratio - a.result.ratio ||
        b.result.compared - a.result.compared,
    );
}

/** Direct single-pair lookup for /matches/[id], avoiding a full candidate scan. */
export async function findCandidateById(user: User, candidateId: string): Promise<Candidate | null> {
  if (candidateId === user.id || !UUID.test(candidateId)) return null;
  const mine = await getProfiles(user.id);
  if (!mine) return null;

  const [row] = await sql<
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
      SELECT c.geog, lower(c.name) AS name, c.country FROM profiles p JOIN cities c ON c.id = p.city_id
      WHERE p.user_id = ${user.id} AND p.kind = 'twin'
    ), mm AS (
      SELECT c.geog, lower(c.name) AS name, c.country FROM profiles p JOIN cities c ON c.id = p.city_id
      WHERE p.user_id = ${user.id} AND p.kind = 'me'
    ), my AS (
      SELECT
        (SELECT geog FROM mt) AS twin_geog, (SELECT name FROM mt) AS twin_name, (SELECT country FROM mt) AS twin_country,
        (SELECT geog FROM mm) AS me_geog, (SELECT name FROM mm) AS me_name, (SELECT country FROM mm) AS me_country
    )
    SELECT u.id, u.alias,
      to_jsonb(bt) - 'user_id' - 'kind' - 'city_id'
        || jsonb_build_object('city', jsonb_build_object('id', ct.id, 'name', ct.name, 'country', ct.country)) AS twin,
      to_jsonb(bm) - 'user_id' - 'kind' - 'city_id'
        || jsonb_build_object('city', jsonb_build_object('id', cm.id, 'name', cm.name, 'country', cm.country)) AS me,
      d.mine AS d_mine,
      d.theirs AS d_theirs
    FROM my, users u
    JOIN profiles bt ON bt.user_id = u.id AND bt.kind = 'twin'
    JOIN profiles bm ON bm.user_id = u.id AND bm.kind = 'me'
    JOIN cities ct ON ct.id = bt.city_id
    JOIN cities cm ON cm.id = bm.city_id
    CROSS JOIN LATERAL (SELECT
      CASE WHEN my.twin_name = lower(cm.name) AND my.twin_country = cm.country THEN 0
        ELSE ST_Distance(my.twin_geog, cm.geog) / 1000 END AS mine,
      CASE WHEN lower(ct.name) = my.me_name AND ct.country = my.me_country THEN 0
        ELSE ST_Distance(ct.geog, my.me_geog) / 1000 END AS theirs
    ) d
    WHERE u.id = ${candidateId}
      AND (d.mine <= ${RADIUS_KM} OR d.theirs <= ${RADIUS_KM})`;

  if (!row) return null;
  const result = scoreMatch(mine.twin, mine.me, row.twin, row.me, row.d_mine, row.d_theirs);
  if (result.ratio <= 0) return null;
  return { id: row.id, alias: row.alias, twin: row.twin, me: row.me, result };
}

export async function getConfirmations(me: string, other: string) {
  const rows = await sql<{ from_user: string }[]>`
    SELECT from_user FROM confirmations
    WHERE (from_user = ${me} AND to_user = ${other}) OR (from_user = ${other} AND to_user = ${me})`;
  return {
    iConfirmed: rows.some((r) => r.from_user === me),
    theyConfirmed: rows.some((r) => r.from_user === other),
  };
}

export async function getUserById(id: string) {
  const [u] = await sql<{ id: string; alias: string; contact: string | null; is_adult: boolean }[]>`
    SELECT id, alias, contact, is_adult FROM users WHERE id = ${id}`;
  return u ?? null;
}

export async function countSearchers(): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users`;
  return n;
}
