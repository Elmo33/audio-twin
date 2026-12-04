import { connection } from "next/server";
import { RUN_LIMIT, runNotify, runPerfect, sentToday } from "@/lib/notify";
import { findPerfectPairs } from "@/lib/stats";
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

  const left = Math.min(RUN_LIMIT, dailyLimit() - (await sentToday()));
  // Perfect twins first: nobody's yes will ever announce them. If finding them fails (it has a
  // statement timeout), this run just sends the yes emails.
  const pairs = left > 0 ? await findPerfectPairs().catch((err) => (console.error("perfect pairs failed", err), [])) : [];
  const perfect = await runPerfect(sendWithResend, left, pairs);
  const yes = await runNotify(sendWithResend, left - perfect.sent);
  return Response.json({ perfect, yes });
}
