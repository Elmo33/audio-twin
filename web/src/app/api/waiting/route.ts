import { connection } from "next/server";
import { countWaiting, currentUser } from "@/lib/data";
import { RETRY_AFTER_SECONDS, isOutage } from "@/lib/retry";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * How many matches are waiting on this person's "yes", for the badge next to "My matches" in the
 * header. Only called when SESSION_FLAG_COOKIE says there is a card, and at most every few minutes
 * per tab (see MatchesNavLink), so first-time visitors never run a function here.
 */
export async function GET() {
  // Per request, never prerendered. Outside the try, so the build's prerender bail-out isn't caught as an error.
  await connection();
  try {
    const user = await currentUser();
    const waiting = user ? await countWaiting(user) : 0;
    return Response.json({ waiting }, { headers: NO_STORE });
  } catch (err) {
    console.error("waiting count failed", err);
    // The badge is optional: the client simply shows none.
    return Response.json(
      { error: isOutage(err) ? "unavailable" : "generic" },
      { status: isOutage(err) ? 503 : 500, headers: { ...NO_STORE, "Retry-After": String(RETRY_AFTER_SECONDS) } },
    );
  }
}
