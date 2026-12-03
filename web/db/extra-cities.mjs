// Reads db/extra-cities.txt: places GeoNames' cities1000 dump leaves out, added by hand.
// Format and rules are described at the top of that file.

/**
 * A stable id from name and country. Negative, so it can never collide with a GeoNames id
 * (those are all positive), and the same line always maps to the same row.
 */
export function extraCityId(name, country) {
  let h = 0x811c9dc5; // FNV-1a, 32-bit
  for (const b of new TextEncoder().encode(`${name.trim().toLowerCase()}|${country.trim().toUpperCase()}`)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return -(1 + (h % 2_000_000_000));
}

/** Throws on a bad line, naming it, so a typo fails the build instead of silently dropping a city. */
export function parseExtraCities(text) {
  const out = [];
  const seen = new Map();
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const bad = (why) => new Error(`extra-cities.txt line ${i + 1}: ${why}: ${line}`);
    const f = line.split("|").map((s) => s.trim());
    if (f.length < 4 || f.length > 5) throw bad("expected name | country | region | lat, lon | population");
    const [name, country, region, coords, pop = ""] = f;
    if (!name) throw bad("missing name");
    if (!/^[A-Za-z]{2}$/.test(country)) throw bad("country must be a 2-letter code like CA");
    const [lat, lon, ...rest] = coords.split(",").map((s) => Number(s.trim()));
    if (rest.length || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      throw bad("coordinates must be 'latitude, longitude'");
    const population = pop === "" ? 0 : Number(pop.replace(/[,_ ]/g, ""));
    if (!Number.isInteger(population) || population < 0) throw bad("population must be a whole number");
    const id = extraCityId(name, country);
    if (seen.has(id)) throw bad(`same name and country as line ${seen.get(id)}`);
    seen.set(id, i + 1);
    out.push({
      id,
      name,
      // The picker matches on this too, so "Montreal" finds "Montréal".
      ascii_name: name.normalize("NFD").replace(/[̀-ͯ]/g, ""),
      country: country.toUpperCase(),
      region,
      population,
      lat,
      lon,
    });
  });
  return out;
}
