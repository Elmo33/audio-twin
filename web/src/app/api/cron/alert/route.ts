import { connection } from "next/server";
import { runAdminAlert } from "@/lib/admin-alert";
import { emailConfigured, sendWithResend } from "@/lib/email";

export const maxDuration = 120;

/**
 * Emails the site owner about new strong, confirmed v2 pairs (lib/admin-alert.ts). Called hourly by
 * Vercel Cron (vercel.json) with `Authorization: Bearer $CRON_SECRET`. Does nothing until
 * ADMIN_ALERT_EMAIL, RESEND_API_KEY and EMAIL_FROM are set.
 */
export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!emailConfigured()) return Response.json({ skipped: "email not configured" });
  try {
    return Response.json(await runAdminAlert(sendWithResend));
  } catch (err) {
    console.error("admin alert cron failed", err);
    return Response.json({ ok: false }, { status: 500 });
  }
}
