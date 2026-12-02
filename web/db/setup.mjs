// Usage: node db/setup.mjs [path/to/cities15000.txt]
import { readFileSync } from "node:fs";
import postgres from "postgres";

const url = process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin";
const citiesFile = process.argv[2] ?? new URL("../../data/cities15000.txt", import.meta.url).pathname;
const sql = postgres(url, { max: 1, onnotice: () => {} });

await sql.file(new URL("./schema.sql", import.meta.url).pathname);
console.log("schema ok");

const [{ count }] = await sql`SELECT count(*)::int AS count FROM cities`;
if (count > 0) {
  console.log(`cities already loaded (${count})`);
} else {
  const rows = readFileSync(citiesFile, "utf8")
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
        population: Number(f[14]) || 0,
        lat: Number(f[4]),
        lon: Number(f[5]),
      };
    });

  for (let i = 0; i < rows.length; i += 2000) {
    const batch = rows.slice(i, i + 2000);
    await sql`
      INSERT INTO cities (id, name, ascii_name, alt_names, country, population, geog)
      SELECT id, name, ascii_name, alt_names, country, population,
             ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography
      FROM jsonb_to_recordset(${sql.json(batch)}) AS t(
        id int, name text, ascii_name text, alt_names text, country text,
        population int, lat float8, lon float8)
    `;
  }
  console.log(`loaded ${rows.length} cities`);
}

await sql.end();
