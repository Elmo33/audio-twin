"use client";

import { useEffect } from "react";
import { legacyCheckedCookie, shouldCheckLegacy } from "@/lib/legacy-hop";
import { LEGACY_ORIGIN, PUBLIC_HOST } from "@/lib/site";

/**
 * Rendered only on the logged-out matches page. Cards made before the domain move keep their sign-in
 * cookie on audio-twin.vercel.app, which this host can't read, so the browser goes there once
 * (app/migrate/route.ts) and comes back signed in, or just comes back if it has no card there.
 *
 * The flag is set and read back before leaving: if the browser didn't keep it, it doesn't go at all.
 */
export function LegacyCardHop() {
  useEffect(() => {
    if (!shouldCheckLegacy(document.cookie, location.host, PUBLIC_HOST)) return;
    document.cookie = legacyCheckedCookie(location.protocol === "https:");
    if (shouldCheckLegacy(document.cookie, location.host, PUBLIC_HOST)) return;
    location.replace(`${LEGACY_ORIGIN}/migrate`);
  }, []);
  return null;
}
