// Usage: node db/setup.mjs [--ci]
// Idempotent. --ci (Vercel build) skips when no database is configured and downloads GeoNames if needed.
import { existsSync, readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import postgres from "postgres";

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
console.log("schema ok");

const [{ count, missingRegion }] = await sql`
  SELECT count(*)::int AS count, EXISTS (SELECT 1 FROM cities WHERE region IS NULL) AS "missingRegion" FROM cities`;

if (count >= MIN_ROWS && !missingRegion) {
  console.log(`cities already loaded (${count})`);
} else {
  const rows = await parseCities();
  for (let i = 0; i < rows.length; i += 2000) {
    const batch = sql.json(rows.slice(i, i + 2000));
    if (count < MIN_ROWS) {
      await sql`
        INSERT INTO cities (id, name, ascii_name, alt_names, country, region, population, geog)
        SELECT id, name, ascii_name, alt_names, country, region, population,
               ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography
        FROM jsonb_to_recordset(${batch}) AS t(
          id int, name text, ascii_name text, alt_names text, country text, region text,
          population int, lat float8, lon float8)
        ON CONFLICT (id) DO NOTHING`;
    }
    // Row-level updates only, so live searches keep working while this runs.
    await sql`
      UPDATE cities c SET region = t.region
      FROM jsonb_to_recordset(${batch}) AS t(id int, region text)
      WHERE c.id = t.id AND c.region IS NULL`;
  }
  // Rows not in the current dump (removed by GeoNames) get no region rather than blocking future runs.
  await sql`UPDATE cities SET region = '' WHERE region IS NULL`;
  const [{ total }] = await sql`SELECT count(*)::int AS total FROM cities`;
  console.log(`cities ready: ${total}, regions backfilled`);
}

await sql.end();
