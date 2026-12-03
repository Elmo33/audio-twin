import { reportMissingCity } from "@/lib/city-report";
import { RETRY_AFTER_SECONDS, isOutage } from "@/lib/retry";

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BODY = 2_000;

// Route handlers don't get Server Actions' built-in Origin check, so this is the CSRF guard.
function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** "Can't find my city" from the city picker. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "forbidden" }, { status: 403, headers: NO_STORE });
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return Response.json({ error: "bad_request" }, { status: 415, headers: NO_STORE });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "bad_request" }, { status: 413, headers: NO_STORE });
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400, headers: NO_STORE });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  try {
    const err = await reportMissingCity(input, ip);
    if (err === "rate_limited") return Response.json({ error: err }, { status: 429, headers: NO_STORE });
    if (err) return Response.json({ error: err }, { status: 422, headers: NO_STORE });
    return Response.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    console.error("city report failed", e);
    if (!isOutage(e)) return Response.json({ error: "generic" }, { status: 500, headers: NO_STORE });
    return Response.json(
      { error: "unavailable" },
      { status: 503, headers: { ...NO_STORE, "Retry-After": String(RETRY_AFTER_SECONDS) } },
    );
  }
}
