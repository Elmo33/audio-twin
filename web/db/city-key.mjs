// How city names are keyed for search, shared by db/cities-export.mjs (which builds the shards) and
// src/lib/cities.ts (which turns what people type into a query), so both sides always agree.
//
// Punctuation people type differently doesn't count: apostrophes are dropped and dots, hyphens and
// underscores become spaces, so "St.John's", "St Johns" and "St. John's" are all "st johns", and
// "Saint Denis" finds "Saint-Denis".

/** Lowercase, with apostrophes removed and dots, hyphens and underscores read as spaces. */
export const cityKey = (s) =>
  s
    .toLowerCase()
    .replace(/['’‘`ʼ]/g, "")
    .replace(/[.\-‐‑–—_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const SHORT = { saint: "st", sainte: "ste" };
const LONG = { st: "saint", ste: "sainte" };

/**
 * Every key a name is listed under: its cityKey, plus the same with "Saint" written "St" and the other
 * way round, so "st paul" finds "Saint Paul" and "saint louis" finds "St. Louis". Queries are only ever
 * cityKey'd: the names carry both spellings.
 * @param {string} name
 * @returns {string[]}
 */
export function cityKeys(name) {
  const key = cityKey(name);
  if (!key) return [];
  const words = key.split(" ");
  const swap = (map) => words.map((w) => map[w] ?? w).join(" ");
  return [...new Set([key, swap(SHORT), swap(LONG)])];
}
