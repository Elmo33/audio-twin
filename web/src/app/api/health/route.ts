import { connection } from "next/server";
import { sql } from "@/lib/db";
import { isOutage } from "@/lib/retry";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * For the production smoke tests (.github/workflows/smoke.yml). Read-only: one trivial query, so the
 * check proves the function can reach the database without touching anyone's data. Reports the
 * deployed commit so a post-deploy run can confirm the new deployment is the one serving traffic.
 */
export async function GET() {
  // Per request, never prerendered. Outside the try, so the build's prerender bail-out isn't caught as an error.
  await connection();
  const commit = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? null;
  const started = Date.now();
  try {
    await sql`SELECT 1 FROM cities LIMIT 1`;
    return Response.json({ ok: true, db: true, dbMs: Date.now() - started, commit }, { headers: NO_STORE });
  } catch (err) {
    console.error("health check failed", err);
    return Response.json(
      { ok: false, db: false, error: isOutage(err) ? "unavailable" : "generic", commit },
      { status: 503, headers: NO_STORE },
    );
  }
}
