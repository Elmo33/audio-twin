import { connection } from "next/server";
import { purgeExpired } from "@/lib/retention";
import { saveMatchStats } from "@/lib/stats";

// STATS_TIMEOUT_SEC (180) for the pairs search plus room for the counts. Must be a literal.
export const maxDuration = 240;

/**
 * Deletes data past its retention (lib/retention.ts), then recomputes the site's match numbers and
 * stores them for the pages (lib/stats.ts saveMatchStats).
 * Called every 30 minutes by Vercel Cron (vercel.json) with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  // Never throws: each step logs its own failure, and the stats still run.
  const purged = await purgeExpired();
  try {
    const stats = await saveMatchStats();
    return Response.json({ ok: true, ms: Date.now() - started, purged, stats });
  } catch (err) {
    // The pages keep showing the last stored numbers.
    console.error("stats cron failed", err);
    return Response.json({ ok: false, ms: Date.now() - started }, { status: 500 });
  }
}
