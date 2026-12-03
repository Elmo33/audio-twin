// Usage: node db/city-reports.mjs [limit=50]          — towns people couldn't find, most reported first
//        node db/city-reports.mjs --done "Name" "Country"  — remove a report once it's in extra-cities.txt
//
// To add one, put a line in db/extra-cities.txt (name | country code | region | lat, lon) and deploy.
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", { max: 1, onnotice: () => {} });
const key = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

if (process.argv[2] === "--done") {
  const [name, country] = process.argv.slice(3);
  if (!name || !country) throw new Error('usage: --done "Name" "Country"');
  const rows = await sql`DELETE FROM city_reports WHERE name_key = ${key(name)} AND country_key = ${key(country)} RETURNING name`;
  console.log(rows.length ? `removed ${name}, ${country}` : `no report for ${name}, ${country}`);
} else {
  const limit = Number(process.argv[2] ?? 50);
  // "same name in db": cities with that name anywhere, to spot spelling slips and places that are
  // already searchable (maybe under another country than the reporter expected).
  const rows = await sql`
    SELECT r.count AS reports, r.name, r.region, r.country,
      (SELECT string_agg(DISTINCT c.country, ' ') FROM cities c WHERE lower(c.ascii_name) = r.name_key) AS "same name in db",
      to_char(r.last_at, 'YYYY-MM-DD') AS last
    FROM city_reports r
    ORDER BY r.count DESC, r.last_at DESC
    LIMIT ${limit}`;
  console.table(rows);
}
await sql.end();
