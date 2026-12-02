import { RETRY_AFTER_SECONDS, isOutage } from "@/lib/retry";
import { submitProfiles } from "@/lib/submit";

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BODY = 16_000;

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

  let err;
  try {
    err = await submitProfiles(input as Parameters<typeof submitProfiles>[0]);
  } catch (e) {
    console.error("submit failed", e);
    // Anything else (a bad city id, a bug) fails the same way on every retry, so it isn't an outage.
    if (!isOutage(e)) return Response.json({ error: "generic" }, { status: 500, headers: NO_STORE });
    // The DB being down or overloaded. A 503 with Retry-After tells the form to say so and to space
    // out the retry.
    return Response.json(
      { error: "unavailable" },
      { status: 503, headers: { ...NO_STORE, "Retry-After": String(RETRY_AFTER_SECONDS) } },
    );
  }
  return Response.json(err ?? { ok: true }, { status: err ? 422 : 200, headers: NO_STORE });
}
