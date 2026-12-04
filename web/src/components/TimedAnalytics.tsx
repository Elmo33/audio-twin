"use client";

import { Analytics } from "@vercel/analytics/next";

/**
 * Vercel Web Analytics, switched on only for a time window to keep event costs down.
 * Set NEXT_PUBLIC_ANALYTICS_UNTIL to an ISO time (e.g. 2026-12-04T22:20:00Z) and redeploy;
 * after that time nothing more is sent (checked on every event), without another deploy.
 * Unset means the script isn't loaded at all.
 */
const UNTIL = Date.parse(process.env.NEXT_PUBLIC_ANALYTICS_UNTIL ?? "");

export function TimedAnalytics() {
  if (!Number.isFinite(UNTIL)) return null;
  return <Analytics beforeSend={(event) => (Date.now() < UNTIL ? event : null)} />;
}
