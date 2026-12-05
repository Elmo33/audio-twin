"use client";

import { useEffect } from "react";
import { SESSION_FLAG } from "@/lib/session-flag";

/**
 * Sets SESSION_FLAG for people whose session predates it, so the static /find still prefills their
 * card. Rendered only where the server has just confirmed there is a session. `maxAge` is the card's
 * cardCookieMaxAge (by its privacy policy).
 */
export function HasCardFlag({ maxAge }: { maxAge: number }) {
  useEffect(() => {
    if (document.cookie.split("; ").includes(`${SESSION_FLAG}=1`)) return;
    const secure = location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${SESSION_FLAG}=1; max-age=${maxAge}; path=/; samesite=lax${secure}`;
  }, [maxAge]);
  return null;
}
