import { connection } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { purgeExpired } from "@/lib/retention";

const NO_STORE = { "Cache-Control": "private, no-store" };

// Long enough for purgeExpired's own time budget plus one last batch.
export const maxDuration = 60;

/**
 * Deletes cards and rate-limit rows that are past their retention period. Called every hour by
 * Vercel Cron (see vercel.json), which is what makes "deleted after 60 days" true when nobody is
 * submitting. Needs CRON_SECRET set on the Vercel project: without it every call is refused.
 */
export async function GET(req: Request) {
  // Per request, never prerendered. Outside the try, so the build's prerender bail-out isn't caught as an error.
  await connection();
  if (!cronAuthorized(req.headers.get("authorization"))) {
    // Loud on purpose: a missing secret would otherwise stop all deletion without a trace.
    if (!process.env.CRON_SECRET) console.error("purge skipped: CRON_SECRET is not set");
    return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  try {
    const result = await purgeExpired();
    // Counts only, so the logs show the purge is running and whether it's keeping up.
    console.log("purge", result);
    return Response.json(result, { headers: NO_STORE });
  } catch (err) {
    console.error("purge failed", err);
    return Response.json({ error: "generic" }, { status: 500, headers: NO_STORE });
  }
}
