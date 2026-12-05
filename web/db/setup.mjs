// Usage: node db/setup.mjs [--ci]
// Idempotent. --ci (Vercel build) skips when no database is configured and downloads GeoNames if needed.
import { existsSync, readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import postgres from "postgres";
import { parseExtraCities } from "./extra-cities.mjs";

const DATASET = "cities1000";
// GeoNames ids are stable, so a database loaded from a smaller dump is topped up in place.
const MIN_ROWS = 100_000;
const GEONAMES = "https://download.geonames.org/export/dump";

const ci = process.argv.includes("--ci");
const envUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (ci && !envUrl) {
  console.log("db setup skipped: no DATABASE_URL");
  process.exit(0);
}
const url = envUrl ?? "postgres://twin:twin@localhost:5433/twin";
const dataFile = (name) => new URL(`../../data/${name}`, import.meta.url).pathname;
const sql = postgres(url, { max: 1, onnotice: () => {} });

async function readCities() {
  if (existsSync(dataFile(`${DATASET}.txt`))) return readFileSync(dataFile(`${DATASET}.txt`), "utf8");
  const res = await fetch(`${GEONAMES}/${DATASET}.zip`);
  if (!res.ok) throw new Error(`GeoNames download failed: ${res.status}`);
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  return new TextDecoder().decode(files[`${DATASET}.txt`]);
}

/** "US.MI" → "Michigan" */
async function readRegions() {
  let text;
  if (existsSync(dataFile("admin1CodesASCII.txt"))) text = readFileSync(dataFile("admin1CodesASCII.txt"), "utf8");
  else {
    const res = await fetch(`${GEONAMES}/admin1CodesASCII.txt`);
    if (!res.ok) throw new Error(`GeoNames admin1 download failed: ${res.status}`);
    text = await res.text();
  }
  return new Map(
    text
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const f = line.split("\t");
        return [f[0], f[1]];
      }),
  );
}

async function parseCities() {
  const regions = await readRegions();
  return (await readCities())
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const f = line.split("\t");
      return {
        id: Number(f[0]),
        name: f[1],
        ascii_name: f[2],
        alt_names: f[3],
        country: f[8],
        region: regions.get(`${f[8]}.${f[10]}`) ?? "",
        population: Number(f[14]) || 0,
        lat: Number(f[4]),
        lon: Number(f[5]),
      };
    });
}

// The schema's ALTER TABLEs take exclusive locks even when they're no-ops. Without a
// timeout, one stuck deploy queues every app query behind it and the site hangs.
await sql`SET lock_timeout = '5s'`;
await sql`SET statement_timeout = '120s'`;
await sql.file(new URL("./schema.sql", import.meta.url).pathname);
// Built without blocking writes, so card saves keep working during a deploy. A concurrent build that
// failed (e.g. hit lock_timeout) leaves an invalid index that IF NOT EXISTS would skip, so drop that
// first: submit's ON CONFLICT needs a valid users_submit_key_idx, and the candidate search is only
// fast with valid profiles indexes.
const INDEXES = {
  users_submit_key_idx: "CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS users_submit_key_idx ON users (submit_key_hash)",
  // Everything the candidate search ranks on, so it never reads the rows of people it won't load.
  profiles_match_idx: `CREATE INDEX CONCURRENTLY IF NOT EXISTS profiles_match_idx ON profiles (kind, city_id)
    INCLUDE (user_id, age, star_sign, listens, joined_month, joined_year, shared_artists, listening_age, play_threshold)`,
  // The raw name rides along because Postgres only answers from an expression index alone (no row
  // reads) when the column the expression is built from is in the index too.
  profiles_artist_a_idx: `CREATE INDEX CONCURRENTLY IF NOT EXISTS profiles_artist_a_idx ON profiles (artist_key(artist_a))
    INCLUDE (user_id, artist_a) WHERE kind = 'twin'`,
  profiles_artist_b_idx: `CREATE INDEX CONCURRENTLY IF NOT EXISTS profiles_artist_b_idx ON profiles (artist_key(artist_b))
    INCLUDE (user_id, artist_b) WHERE kind = 'twin'`,
  // submit's cleanup of old rate-limit windows runs on every new card; without this it read the whole table.
  rate_limits_window_idx: "CREATE INDEX CONCURRENTLY IF NOT EXISTS rate_limits_window_idx ON rate_limits (window_start)",
  // The match-email job looks up the yeses each person has received (src/lib/notify.ts).
  confirmations_to_idx: "CREATE INDEX CONCURRENTLY IF NOT EXISTS confirmations_to_idx ON confirmations (to_user)",
  // Retention (src/lib/policy.ts): each policy version's delete reads only its own cards.
  users_v1_created_idx: "CREATE INDEX CONCURRENTLY IF NOT EXISTS users_v1_created_idx ON users (created_at) WHERE policy = 1",
  users_v2_seen_idx:
    "CREATE INDEX CONCURRENTLY IF NOT EXISTS users_v2_seen_idx ON users (coalesce(last_seen_at, created_at)) WHERE policy = 2",
};
for (const [name, create] of Object.entries(INDEXES)) {
  const [invalid] = await sql`SELECT 1 FROM pg_index WHERE indexrelid = to_regclass(${name}) AND NOT indisvalid`;
  if (invalid) await sql.unsafe(`DROP INDEX CONCURRENTLY ${name}`);
  await sql.unsafe(create);
}
console.log("schema ok");

const [{ cities, regions }] = await sql`
  SELECT (SELECT count(*)::int FROM cities) AS cities, (SELECT count(*)::int FROM city_regions) AS regions`;

if (cities >= MIN_ROWS && regions >= MIN_ROWS) {
  console.log(`cities already loaded (${cities}, ${regions} with regions)`);
} else {
  const rows = await parseCities();
  for (let i = 0; i < rows.length; i += 2000) {
    const batch = rows.slice(i, i + 2000);
    if (cities < MIN_ROWS) {
      await sql`
        INSERT INTO cities (id, name, ascii_name, alt_names, country, population, geog)
        SELECT id, name, ascii_name, alt_names, country, population,
               ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography
        FROM jsonb_to_recordset(${sql.json(batch)}) AS t(
          id int, name text, ascii_name text, alt_names text, country text,
          population int, lat float8, lon float8)
        ON CONFLICT (id) DO NOTHING`;
    }
    const named = batch.filter((r) => r.region).map(({ id, region }) => ({ id, region }));
    await sql`
      INSERT INTO city_regions (id, region)
      SELECT id, region FROM jsonb_to_recordset(${sql.json(named)}) AS t(id int, region text)
      ON CONFLICT (id) DO NOTHING`;
  }
  const [{ total, withRegion }] = await sql`
    SELECT (SELECT count(*)::int FROM cities) AS total, (SELECT count(*)::int FROM city_regions) AS "withRegion"`;
  console.log(`cities ready: ${total}, ${withRegion} with regions`);
}

// Hand-added places (db/extra-cities.txt). Upserted on every deploy, so edits to a line take effect.
const extras = parseExtraCities(readFileSync(new URL("./extra-cities.txt", import.meta.url), "utf8"));
if (extras.length) {
  await sql`
    INSERT INTO cities (id, name, ascii_name, alt_names, country, population, geog)
    SELECT id, name, ascii_name, '', country, population, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography
    FROM jsonb_to_recordset(${sql.json(extras)}) AS t(
      id int, name text, ascii_name text, country text, population int, lat float8, lon float8)
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name, ascii_name = EXCLUDED.ascii_name, country = EXCLUDED.country,
      population = EXCLUDED.population, geog = EXCLUDED.geog
    -- Only rows that changed: a rewrite touches the trigram indexes (see city_regions in schema.sql).
    WHERE (cities.name, cities.ascii_name, cities.country, cities.population, cities.geog::text)
      IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.ascii_name, EXCLUDED.country, EXCLUDED.population, EXCLUDED.geog::text)`;
  const named = extras.filter((c) => c.region).map(({ id, region }) => ({ id, region }));
  await sql`
    INSERT INTO city_regions (id, region)
    SELECT id, region FROM jsonb_to_recordset(${sql.json(named)}) AS t(id int, region text)
    ON CONFLICT (id) DO UPDATE SET region = EXCLUDED.region WHERE city_regions.region <> EXCLUDED.region`;
  console.log(`extra cities: ${extras.length}`);
}

await sql.end();
