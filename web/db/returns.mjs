// Usage: node db/returns.mjs [days=14]   — how many people come back to their matches (visits table)
// Counted from when visit logging started: cards made before that only show returns after it.
import postgres from "postgres";

const days = Number(process.argv[2] ?? 14);
const sql = postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", { max: 1 });

const [{ since }] = await sql`SELECT min(day) AS since FROM visits`;
if (!since) {
  console.log("No visits logged yet.");
  await sql.end();
  process.exit(0);
}
console.log(`Visits logged since ${since.toISOString().slice(0, 10)} (UTC days)\n`);

// By the day the card was made: of those, how many opened their matches again on a later day.
const cohorts = await sql`
  WITH c AS (
    SELECT u.id, (u.created_at AT TIME ZONE 'UTC')::date AS made FROM users u
    WHERE u.created_at >= (SELECT min(day) FROM visits) AND u.created_at > now() - make_interval(days => ${days})
  )
  SELECT c.made::text AS card_made,
    count(*)::int AS cards,
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM visits v WHERE v.user_id = c.id AND v.day > c.made))::int AS came_back,
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM visits v WHERE v.user_id = c.id AND v.day = c.made + 1))::int AS next_day,
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM visits v WHERE v.user_id = c.id AND v.day > c.made AND v.day <= c.made + 7))::int AS within_7_days,
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM visits v WHERE v.user_id = c.id AND v.day > c.made AND v.via = 'email'))::int AS back_via_email
  FROM c GROUP BY c.made ORDER BY c.made`;
console.log("By day the card was made (later days are still filling in):");
console.table(cohorts.map((r) => ({ ...r, came_back_pct: r.cards ? +((100 * r.came_back) / r.cards).toFixed(1) : 0 })));

// Each day: how many opened their matches, and how many of those made their card on an earlier day.
const daily = await sql`
  SELECT v.day::text AS day,
    count(*)::int AS people,
    count(*) FILTER (WHERE (u.created_at AT TIME ZONE 'UTC')::date < v.day)::int AS returning,
    count(*) FILTER (WHERE v.via = 'email')::int AS via_email
  FROM visits v JOIN users u ON u.id = v.user_id
  WHERE v.day > current_date - ${days}::int
  GROUP BY v.day ORDER BY v.day`;
console.log("\nPeople opening their matches per day:");
console.table(daily);

await sql.end();
