import { connection } from "next/server";
import { saveProofIfStale } from "@/lib/proof";

// PROOF_TIMEOUT_SEC (240) for the query plus a little room. Must be a literal.
export const maxDuration = 280;

/**
 * Recomputes the home page's "is it real?" numbers when they're older than a day (lib/proof.ts).
 * Called every hour by Vercel Cron (vercel.json) with `Authorization: Bearer $CRON_SECRET`; most calls
 * find them fresh and return at once.
 */
export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  try {
    const stats = await saveProofIfStale();
    return Response.json({ ok: true, ms: Date.now() - started, recomputed: !!stats, stats });
  } catch (err) {
    // The page keeps showing the last stored numbers.
    console.error("proof cron failed", err);
    return Response.json({ ok: false, ms: Date.now() - started }, { status: 500 });
  }
}
