import { connection } from "next/server";
import { RUN_LIMIT, runNotify, sentToday } from "@/lib/notify";
import { dailyLimit, emailConfigured, sendWithResend } from "@/lib/email";

// RUN_LIMIT emails at Resend's rate, with room to spare.
export const maxDuration = 60;

/**
 * Sends the match emails that are due. Called hourly by Vercel Cron (vercel.json), which sends
 * `Authorization: Bearer $CRON_SECRET`. Does nothing until CRON_SECRET, RESEND_API_KEY and EMAIL_FROM
 * are set.
 */
export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!emailConfigured()) return Response.json({ skipped: "email not configured" });

  const left = dailyLimit() - (await sentToday());
  const result = await runNotify(sendWithResend, Math.min(RUN_LIMIT, left));
  return Response.json({ ...result, leftToday: Math.max(0, left - result.sent) });
}
