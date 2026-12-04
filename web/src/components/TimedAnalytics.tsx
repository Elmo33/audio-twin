"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

/**
 * Vercel Web Analytics, switched on only for a time window to keep event costs down.
 * Set NEXT_PUBLIC_ANALYTICS_UNTIL to an ISO time (e.g. 2026-12-04T22:20:00Z) and redeploy;
 * after that time nothing more is sent (checked on every event), without another deploy.
 * Unset means the script isn't loaded at all.
 */
const UNTIL = Date.parse(process.env.NEXT_PUBLIC_ANALYTICS_UNTIL ?? "");

/**
 * What Vercel gets as the page: the path only, with ids replaced. A match page's URL holds another
 * person's card id, and query strings can hold anything, so neither leaves the browser. The privacy
 * policy describes this.
 */
export function cleanAnalyticsUrl(raw: string): string {
  const url = new URL(raw);
  const path = url.pathname.replace(/^\/matches\/[^/]+/, "/matches/[id]").replace(/^\/(r|u)\/[^/]+/, "/$1/[token]");
  return `${url.origin}${path}`;
}

export function TimedAnalytics() {
  if (!Number.isFinite(UNTIL)) return null;
  return (
    <Analytics
      beforeSend={(event: BeforeSendEvent) => (Date.now() < UNTIL ? { ...event, url: cleanAnalyticsUrl(event.url) } : null)}
    />
  );
}
