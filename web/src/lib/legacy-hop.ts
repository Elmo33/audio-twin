import { LEGACY_CHECKED } from "./session-flag";

/**
 * Whether the logged-out matches page should send the browser once through the old host's /migrate,
 * which moves a card saved on audio-twin.vercel.app (its cookie only reaches that host) to this one.
 *
 * Only on the production host: preview and local builds would otherwise bounce to production.
 * Only once: the caller sets LEGACY_CHECKED first and calls this again with the cookies that stuck,
 * so a browser that refuses cookies is never sent round in a loop.
 */
export function shouldCheckLegacy(cookies: string, host: string, publicHost: string): boolean {
  if (host.toLowerCase() !== publicHost.toLowerCase()) return false;
  return !cookies.split("; ").includes(`${LEGACY_CHECKED}=1`);
}

export function legacyCheckedCookie(secure: boolean): string {
  return `${LEGACY_CHECKED}=1; max-age=${60 * 60 * 24 * 365}; path=/; samesite=lax${secure ? "; secure" : ""}`;
}
