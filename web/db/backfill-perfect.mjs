// One-off: count confirmed pairs that were perfect matches before the live counter existed.
//
// Usage:
//   node db/backfill-perfect.mjs --before=<ISO time>            dry run, prints what it would write
//   node db/backfill-perfect.mjs --before=<ISO time> --apply    writes the counters
//
// --before is when the live counter went live (the production deployment's creation time). Pairs
// confirmed from then on are counted by the app itself, so they are skipped here to avoid counting
// them twice. Safe to re-run: it replaces its own rows ('perfect_pair_backfilled') every time.
//
// Scores each pair with the app's own scoreMatch, from the users' current answers. Pairs whose users
// have since deleted their data are gone (confirmed_pairs cascades), so they can't be recovered.
// Campaign attribution is approximate: it uses the campaign of the pair's first user.
import postgres from "postgres";
import { scoreMatch } from "../src/lib/match.ts";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const beforeArg = args.find((a) => a.startsWith("--before="))?.slice("--before=".length);
const before = beforeArg ? new Date(beforeArg) : null;
if (!before || Number.isNaN(before.getTime())) {
  console.error("Missing or invalid --before=<ISO time>, e.g. --before=2026-12-03T00:30:00Z");
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", { max: 1, onnotice: () => {} });

// d_mine / d_theirs use the same distance rule as findCandidates in src/lib/data.ts: cards only show
// a city name, so a same-named city in the same country counts as distance 0. Here "mine" is the
// pair's first user (a) and "theirs" the second (b).
const rows = await sql`
  SELECT cp.created_at, ua.campaign,
    to_jsonb(a_t) - 'user_id' - 'kind' - 'city_id' AS a_twin,
    to_jsonb(a_m) - 'user_id' - 'kind' - 'city_id' AS a_me,
    to_jsonb(b_t) - 'user_id' - 'kind' - 'city_id' AS b_twin,
    to_jsonb(b_m) - 'user_id' - 'kind' - 'city_id' AS b_me,
    CASE WHEN lower(c_at.name) = lower(c_bm.name) AND c_at.country = c_bm.country THEN 0
         ELSE ST_Distance(c_at.geog, c_bm.geog) / 1000 END AS d_mine,
    CASE WHEN lower(c_bt.name) = lower(c_am.name) AND c_bt.country = c_am.country THEN 0
         ELSE ST_Distance(c_bt.geog, c_am.geog) / 1000 END AS d_theirs
  FROM confirmed_pairs cp
  JOIN users ua ON ua.id = cp.user_a
  JOIN profiles a_t ON a_t.user_id = cp.user_a AND a_t.kind = 'twin'
  JOIN profiles a_m ON a_m.user_id = cp.user_a AND a_m.kind = 'me'
  JOIN profiles b_t ON b_t.user_id = cp.user_b AND b_t.kind = 'twin'
  JOIN profiles b_m ON b_m.user_id = cp.user_b AND b_m.kind = 'me'
  JOIN cities c_at ON c_at.id = a_t.city_id
  JOIN cities c_am ON c_am.id = a_m.city_id
  JOIN cities c_bt ON c_bt.id = b_t.city_id
  JOIN cities c_bm ON c_bm.id = b_m.city_id
  WHERE cp.created_at < ${before}`;

const [{ total, skipped }] = await sql`
  SELECT count(*) FILTER (WHERE created_at < ${before})::int AS total,
         count(*) FILTER (WHERE created_at >= ${before})::int AS skipped
  FROM confirmed_pairs`;

// (day, campaign) -> perfect pairs
const buckets = new Map();
let perfect = 0;
for (const r of rows) {
  const result = scoreMatch(r.a_twin, r.a_me, r.b_twin, r.b_me, r.d_mine, r.d_theirs);
  // ratio > 0 mirrors findCandidates: a pair with nothing comparable never shows up as a match
  if (!result.mutual || result.ratio <= 0) continue;
  perfect++;
  const key = `${r.created_at.toISOString().slice(0, 10)}\t${r.campaign}`;
  buckets.set(key, (buckets.get(key) ?? 0) + 1);
}

console.log(`Confirmed pairs before ${before.toISOString()}: ${total} (${skipped} later ones are counted live)`);
console.log(`Scored ${rows.length}; ${total - rows.length} skipped because a profile or city is missing`);
console.log(`Perfect matches: ${perfect}`);

if (!apply) {
  console.log("Dry run, nothing written. Add --apply to write the counters.");
} else {
  await sql.begin(async (tx) => {
    await tx`DELETE FROM analytics_daily WHERE event = 'perfect_pair_backfilled'`;
    for (const [key, count] of buckets) {
      const [day, campaign] = key.split("\t");
      await tx`
        INSERT INTO analytics_daily (day, event, campaign, count)
        VALUES (${day}, 'perfect_pair_backfilled', ${campaign}, ${count})`;
    }
  });
  const [{ n }] = await sql`
    SELECT coalesce(sum(count), 0)::int AS n FROM analytics_daily
    WHERE event IN ('perfect_pair_confirmed', 'perfect_pair_backfilled')`;
  console.log(`Written. The home page counter now totals ${n} (it refreshes within a few minutes).`);
}

await sql.end();
