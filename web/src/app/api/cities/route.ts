import type { NextRequest } from "next/server";
import { sql } from "@/lib/db";

const CACHE = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";
// Short: the picker waits this long (plus jitter) before searching again. Never cached.
const UNAVAILABLE = { "Cache-Control": "no-store", "Retry-After": "5" };

export async function GET(req: NextRequest) {
  // "London, England" → "london": people type the country or state after a comma.
  const q = (req.nextUrl.searchParams.get("q") ?? "").split(",")[0].trim().toLowerCase().slice(0, 60).replace(/[%_\\]/g, "");
  if (q.length < 2) return Response.json([]);

  try {
    return Response.json(await search(q), { headers: { "Cache-Control": CACHE } });
  } catch (err) {
    console.error("cities search failed", err);
    return Response.json({ error: "unavailable" }, { status: 503, headers: UNAVAILABLE });
  }
}

async function search(q: string) {
  const prefix = q + "%";
  // Every branch must stay index-backed (prefix btree / trigram); a seq scan here takes the site down.
  // Trigrams need 3+ chars, so alt names are only searched from 3 chars on.
  const alt =
    q.length >= 3
      ? sql`OR (lower(alt_names) LIKE ${"%" + q + "%"} AND (',' || lower(alt_names)) LIKE ${"%," + prefix})`
      : sql``;
  return sql`
    SELECT c.id, c.name, c.country, r.region
    FROM (
      SELECT id, name, country, population, (lower(name) = ${q} OR lower(ascii_name) = ${q}) AS exact
      FROM cities
      WHERE lower(name) LIKE ${prefix}
         OR lower(ascii_name) LIKE ${prefix}
         ${alt}
      ORDER BY exact DESC, population DESC
      LIMIT 8
    ) c
    LEFT JOIN city_regions r ON r.id = c.id
    ORDER BY c.exact DESC, c.population DESC`;
}
