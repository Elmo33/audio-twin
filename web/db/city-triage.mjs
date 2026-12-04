// Usage: node db/city-triage.mjs [--all]              — sort "can't find my city" reports into buckets
//        node db/city-triage.mjs --junk "Name" "Country"  — mark a report as junk (kept in city-report-junk.txt)
//
// Buckets, per report:
//   junk     listed in db/city-report-junk.txt (hidden unless --all)
//   added    already a line in db/extra-cities.txt (run city-reports.mjs --done to clear it)
//   exists   the picker already has it under that exact name (or an alternate name) in that country
//   typo?    no exact match, but a close spelling exists in that country: check the suggestion
//   missing  nothing close: a real candidate for db/extra-cities.txt
//   ?country the country didn't resolve to a code, so the lookups ran worldwide
import { appendFileSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { parseExtraCities } from "./extra-cities.mjs";

const key = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const junkFile = new URL("./city-report-junk.txt", import.meta.url);

if (process.argv[2] === "--junk") {
  const [name, country] = process.argv.slice(3);
  if (!name || !country) throw new Error('usage: --junk "Name" "Country"');
  appendFileSync(junkFile, `${name} | ${country}\n`);
  console.log(`marked junk: ${name}, ${country}`);
  process.exit(0);
}

const readLines = (url) => {
  try {
    return readFileSync(url, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  } catch {
    return [];
  }
};
const pairKey = (name, country) => `${key(name)}|${key(country)}`;
const junk = new Set(readLines(junkFile).map((l) => pairKey(...l.split("|").map((s) => s.trim()))));
const extras = parseExtraCities(readFileSync(new URL("./extra-cities.txt", import.meta.url), "utf8"));

// Free-text country → ISO code: country names in the languages people report in ("Alemania",
// "Allemagne", "Германия", "ไทย"…), the code itself, and common aliases and misspellings.
const codes = new Map();
const LANGS = "es fr de it pt tr ru uk pl nl cs sk sv da nb fi hu ro el he ar th zh zh-Hant vi id ms hr sr sr-Latn bs sq lt lv et sl ja ko ka hy az kk uz ky mn fa ur hi bn tl ca is mt en";
const displayNames = LANGS.split(" ").flatMap((l) => {
  try {
    return [new Intl.DisplayNames([l], { type: "region" })];
  } catch {
    return [];
  }
});
// Retired or non-country codes that share a name with a real one (Germany: DD, France: FX, Vietnam: VD…).
const SKIP = new Set("AN BU CS DD FX NH QO RH TP UK VD YD YU ZR XA XB ZZ EU EZ UN".split(" "));
// "St. Kitts & Nevis" is also typed "Saint Kitts and Nevis"; "Macao SAR China" as "Macao".
const variants = (n) => {
  const and = n.replace(/ & /g, " and ");
  return new Set([n, and, and.replace(/^st\. /, "saint "), and.replace(/^st\. /, "st "), n.replace(/ sar china$/, "")]);
};
// English goes last so its names win where two languages spell different countries the same way.
for (const names of displayNames)
  for (let a = 65; a <= 90; a++)
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      const n = names.of(code);
      if (SKIP.has(code) || !n || n === code) continue;
      for (const v of variants(key(n))) codes.set(v, code);
      codes.set(key(code), code);
    }
const aliases = {
  usa: "US", "united states of america": "US", america: "US", uk: "GB", england: "GB", scotland: "GB",
  wales: "GB", "northern ireland": "GB", "great britain": "GB", britain: "GB", holland: "NL",
  "the netherlands": "NL", russia: "RU", "south korea": "KR", korea: "KR", "czech republic": "CZ",
  turkey: "TR", turkiye: "TR", "ivory coast": "CI", uae: "AE", "the philippines": "PH", brasil: "BR",
  espana: "ES", deutschland: "DE", mexico: "MX", "viet nam": "VN",
  // Seen in real reports: other languages, misspellings, and a state or city typed as the country.
  "etats-unis": "US", eua: "US", abd: "US", "unites states": "US", italia: "IT", franca: "FR", "pays-bas": "NL",
  polonia: "PL", ucrania: "UA", rumania: "RO", maroc: "MA", "republica dominicana": "DO", columbia: "CO",
  paraquay: "PY", belguim: "BE", doninica: "DM", "trinida y tobago": "TT", "antigua and barbuda": "AG",
  "brunei darussalam": "BN", "казахстан": "KZ", florida: "US", maine: "US", wisconsin: "US", queens: "US",
  "u.s.": "US", "u.s": "US", findland: "FI", philipines: "PH", philippined: "PH", tunisa: "TN", tailandia: "TH",
  guatamala: "GT", alemania: "DE", magyarorszag: "HU", "dominicsn republic": "DO", "san vicente y las granadinas": "VC",
};
for (const [k, v] of Object.entries(aliases)) codes.set(k, v);
const toCode = (country) => codes.get(key(country)) ?? null;

const sql = postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", { max: 1, onnotice: () => {} });
await sql`SET pg_trgm.similarity_threshold = 0.45`;
const reports = await sql`SELECT name, name_key, country, region, count, to_char(last_at, 'YYYY-MM-DD') AS last FROM city_reports ORDER BY count DESC, last_at DESC`;

const out = [];
for (const r of reports) {
  const code = toCode(r.country);
  const row = { bucket: "", reports: r.count, name: r.name, region: r.region ?? "", country: r.country, code: code ?? "?", hint: "", last: r.last };
  if (junk.has(pairKey(r.name, r.country))) row.bucket = "junk";
  else if (extras.some((e) => key(e.name) === r.name_key && (!code || e.country === code))) row.bucket = "added";
  if (!row.bucket) {
    const k = r.name_key;
    const exact = await sql`
      SELECT c.name, c.country, coalesce(g.region, '') AS region, c.population FROM cities c LEFT JOIN city_regions g ON g.id = c.id
      WHERE (${code}::text IS NULL OR c.country = ${code})
        AND (lower(c.ascii_name) = ${k} OR lower(unaccent(c.name)) = ${k}
             OR (lower(c.alt_names) LIKE ${"%" + k + "%"} AND ${k} = ANY (string_to_array(lower(c.alt_names), ','))))
      ORDER BY c.population DESC LIMIT 3`;
    if (exact.length) {
      row.bucket = "exists";
      row.hint = exact.map((c) => `${c.name}, ${c.region || "-"} ${c.country}`).join(" / ");
    } else {
      const near = await sql`
        SELECT c.name, c.country, coalesce(g.region, '') AS region, similarity(lower(c.ascii_name), ${k}) AS sim
        FROM cities c LEFT JOIN city_regions g ON g.id = c.id
        WHERE lower(c.ascii_name) % ${k} AND (${code}::text IS NULL OR c.country = ${code})
        ORDER BY sim DESC, c.population DESC LIMIT 3`;
      row.bucket = near.length ? "typo?" : "missing";
      row.hint = near.map((c) => `${c.name}, ${c.region || "-"} ${c.country} (${Number(c.sim).toFixed(2)})`).join(" / ");
    }
    if (!code) row.bucket += " ?country";
  }
  out.push(row);
}
await sql.end();

const order = ["missing", "typo?", "exists", "added", "junk"];
const shown = out
  .filter((r) => process.argv.includes("--all") || r.bucket !== "junk")
  .sort((a, b) => order.indexOf(a.bucket.split(" ")[0]) - order.indexOf(b.bucket.split(" ")[0]) || b.reports - a.reports);
console.table(shown);
const tally = Object.fromEntries(order.map((b) => [b, out.filter((r) => r.bucket.startsWith(b)).length]));
console.log(tally);
