"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { CAMPAIGNS } from "@/lib/campaigns";

// Page views must not carry other users' ids or anything but an allowlisted campaign.
function scrub(event: BeforeSendEvent): BeforeSendEvent | null {
  const url = new URL(event.url);
  if (url.pathname.startsWith("/r/")) return null;
  url.pathname = url.pathname.replace(/^\/matches\/[^/]+/, "/matches/[id]");
  const ref = url.searchParams.get("ref")?.trim().toLowerCase();
  url.search = "";
  if (ref) url.searchParams.set("ref", (CAMPAIGNS as readonly string[]).includes(ref) ? ref : "other");
  url.hash = "";
  return { ...event, url: url.toString() };
}

export function WebAnalytics() {
  return <Analytics beforeSend={scrub} />;
}
