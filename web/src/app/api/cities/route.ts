import type { NextRequest } from "next/server";
import { sql } from "@/lib/db";
import { CITY_SEARCH_DEADLINE_MS, RETRY_AFTER_SECONDS, isOutage } from "@/lib/retry";

const CACHE = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";
// Errors are never cached. On an outage the picker waits Retry-After (plus jitter) before searching again.
const NO_STORE = { "Cache-Control": "no-store" };
const UNAVAILABLE = { ...NO_STORE, "Retry-After": String(RETRY_AFTER_SECONDS) };

export async function GET(req: NextRequest) {
  // "London, England" → "london": people type the country or state after a comma.
  const q = (req.nextUrl.searchParams.get("q") ?? "").split(",")[0].trim().toLowerCase().slice(0, 60).replace(/[%_\\]/g, "");
  if (q.length < 2) return Response.json([]);

  // Its own deadline, well under the DB's connect/queue/query timeouts, so the picker gets this 503
  // before it gives up itself. Also cancels the query if the picker drops the request.
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(CITY_SEARCH_DEADLINE_MS)]);
  try {
    return Response.json(await search(q, signal), { headers: { "Cache-Control": CACHE } });
  } catch (err) {
    console.error("cities search failed", err);
    // Anything else (a bug, a bad query) fails the same way on every retry, so it isn't an outage.
    if (!isOutage(err)) return Response.json({ error: "generic" }, { status: 500, headers: NO_STORE });
    return Response.json({ error: "unavailable" }, { status: 503, headers: UNAVAILABLE });
  }
}

async function search(q: string, signal: AbortSignal) {
  const prefix = q + "%";
  // Every branch must stay index-backed (prefix btree / trigram); a seq scan here takes the site down.
  // Trigrams need 3+ chars, so alt names are only searched from 3 chars on.
  const alt =
    q.length >= 3
      ? sql`OR (lower(alt_names) LIKE ${"%" + q + "%"} AND (',' || lower(alt_names)) LIKE ${"%," + prefix})`
      : sql``;
  const query = sql`
    SELECT c.id, c.name, c.country, r.region
    FROM (
      SELECT id, name, country, population, (lower(name) = ${q} OR lower(ascii_name) = ${q}) AS exact
      FROM cities
      WHERE lower(name) LIKE ${prefix}
         OR lower(ascii_name) LIKE ${prefix}
         ${alt}
      ORDER BY exact DESC, population DESC
      LIMIT 30
    ) c
    LEFT JOIN city_regions r ON r.id = c.id
    ORDER BY c.exact DESC, c.population DESC`.signal(signal);
  // Cancelling a sent query waits for the server to confirm, which a stalled pooler never does,
  // so answer at the deadline either way.
  return Promise.race([query, rejectOnAbort(signal)]);
}

function rejectOnAbort(signal: AbortSignal) {
  return new Promise<never>((_, reject) => {
    const fail = () => reject(Object.assign(new Error("city search deadline passed"), { code: "QUERY_TIMEOUT" }));
    if (signal.aborted) fail();
    else signal.addEventListener("abort", fail, { once: true });
  });
}
