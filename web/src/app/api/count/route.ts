import { increment, isClientEvent } from "@/lib/analytics";
import { sql } from "@/lib/db";

/**
 * Adds one to a day's total, for clicks that leave the page: the browser finishes a beacon after
 * leaving, while a server action waits its turn and can be dropped. Nothing about who is read or kept.
 */
export async function POST(req: Request) {
  // Older Safari doesn't send this header, so only an explicit "from elsewhere" is refused.
  if ((req.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin") return new Response(null, { status: 403 });
  const event = new URL(req.url).searchParams.get("event");
  if (!isClientEvent(event)) return new Response(null, { status: 400 });
  await increment(sql, event, "direct");
  return new Response(null, { status: 204 });
}
