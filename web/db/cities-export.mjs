// Usage: node db/cities-export.mjs [--ci]
// Writes the city search index as static JSON shards under public/cities/, so the picker is served
// entirely from the CDN and no search runs a function or touches the database.
//
// Each shard covers one lowercase prefix. It answers that exact prefix with `t` (the top results, in
// the same order the old /api/cities query used) and, when the prefix narrows the list down far
// enough, also lists every city under it in `a`, so the browser can answer any longer query from
// the one file. Prefixes with too many cities are split one character further (`s: 1`).
// The matching rules mirror the old SQL: name or ASCII name starts with the query; from 3 characters
// on, so can any alternate name. Exact name matches first, then population.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import postgres from "postgres";

const LIMIT = 30; // results the picker shows
const MAX_ALL = 500; // cities listed in a shard before it splits further
const MIN_ALT = 3; // alternate names are only searched from 3 characters on
const INLINE = 12; // child lists this small ride along in their parent shard instead of their own file

const ci = process.argv.includes("--ci");
const envUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (ci && !envUrl) {
  console.log("cities export skipped: no DATABASE_URL");
  process.exit(0);
}
const sql = postgres(envUrl ?? "postgres://twin:twin@localhost:5433/twin", { max: 1, onnotice: () => {} });
const rows = await sql`
  SELECT c.id, c.name, c.ascii_name, c.alt_names, c.country, coalesce(r.region, '') AS region, c.population
  FROM cities c LEFT JOIN city_regions r ON r.id = c.id`;
await sql.end();

const out = new URL("../public/cities/", import.meta.url).pathname;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Same normalisation the picker applies to what people type.
const norm = (s) => s.toLowerCase();
const cities = rows.map((r) => {
  const main = [...new Set([norm(r.name), norm(r.ascii_name)].filter(Boolean))];
  const alt = [...new Set(r.alt_names.split(",").map((s) => norm(s.trim())).filter(Boolean))].filter((a) => !main.includes(a));
  return { id: r.id, name: r.name, country: r.country, region: r.region, pop: Number(r.population), main, alt };
});

const cp = (s) => [...s]; // code points, so a prefix never splits a character
/** Keys of `c` a query of this length can match: alternate names only count from MIN_ALT on. */
const searchable = (c, len) => (len >= MIN_ALT ? [...c.main, ...c.alt] : c.main);
const matches = (c, prefix) => searchable(c, prefix.length).some((k) => k.startsWith(prefix));

const rank = (list, q) =>
  list
    .map((c) => ({ c, exact: c.main.includes(q) }))
    .sort((a, b) => Number(b.exact) - Number(a.exact) || b.c.pop - a.c.pop || a.c.id - b.c.id)
    .map(({ c }) => c);

const view = (c) => ({ id: c.id, name: c.name, country: c.country, region: c.region || null });
const fileFor = (prefix) => Buffer.from(prefix, "utf8").toString("hex");

let files = 0;
let bytes = 0;
// [id, name, country, region, population, main keys, alternate keys], only keys under the prefix.
// The browser applies the alternate-name rule itself, by query length.
const entries = (pool, prefix) =>
  pool.map((c) => [
    c.id, c.name, c.country, c.region || null, c.pop,
    c.main.filter((k) => k.startsWith(prefix)),
    c.alt.filter((k) => k.startsWith(prefix)),
  ]);

function write(prefix, body) {
  const json = JSON.stringify(body);
  writeFileSync(`${out}${fileFor(prefix)}.json`, json);
  files++;
  bytes += json.length;
}

/** `pool` holds every city with any key (alternate names included) under `prefix`. */
function build(prefix, pool) {
  // `t` answers this exact prefix, so it follows the query rules for its length.
  const top = rank(pool.filter((c) => matches(c, prefix)), prefix).slice(0, LIMIT).map(view);
  if (pool.length <= MAX_ALL) {
    write(prefix, { t: top, a: entries(pool, prefix) });
    return;
  }
  const len = cp(prefix).length + 1;
  const next = new Map();
  for (const c of pool)
    for (const k of [...c.main, ...c.alt]) {
      if (!k.startsWith(prefix) || cp(k).length < len) continue;
      const p = cp(k).slice(0, len).join("");
      if (!next.has(p)) next.set(p, new Set());
      next.get(p).add(c);
    }
  // Children small enough to inline are listed in `c`; the rest get their own shard.
  const inline = {};
  for (const [p, set] of next) {
    if (set.size <= INLINE) inline[p] = entries([...set], p);
    else build(p, [...set]);
  }
  write(prefix, Object.keys(inline).length ? { t: top, s: 1, c: inline } : { t: top, s: 1 });
}

// Every distinct first character of any key is a root. Queries need 2+ characters, so a root's own
// `t` is never shown; roots exist to group the many tiny 2-character lists (most of them alternate
// names in non-Latin scripts) into few files.
const roots = new Map();
for (const c of cities)
  for (const k of [...c.main, ...c.alt]) {
    if (cp(k).length < 2) continue;
    const p = cp(k)[0];
    if (!roots.has(p)) roots.set(p, new Set());
    roots.get(p).add(c);
  }

for (const [p, pool] of roots) build(p, [...pool]);
console.log(`cities export: ${cities.length} cities, ${files} shards, ${(bytes / 1e6).toFixed(1)} MB`);
