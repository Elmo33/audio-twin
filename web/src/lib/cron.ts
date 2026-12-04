import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * Whether a request to a cron route really comes from the scheduler. Vercel sends
 * `Authorization: Bearer <CRON_SECRET>` with every cron call once that variable is set on the project.
 * With no secret configured nothing is authorized, so the route can't be run by strangers.
 */
export function cronAuthorized(authorization: string | null, secret = process.env.CRON_SECRET): boolean {
  if (!secret || !authorization) return false;
  // Compared as digests so the check takes the same time whatever was sent.
  return timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`));
}
