import "server-only";
import type { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_FLAG_COOKIE } from "./data";
import { cardCookieMaxAge } from "./session-flag";
import type { Policy } from "./policy-version";


/**
 * Signs the browser in to a card: the httpOnly token, plus the readable flag the static /find checks.
 * They last as long as the card's privacy policy allows (cardCookieMaxAge).
 */
export function setSessionCookies(res: NextResponse, token: string, policy: Policy) {
  const secure = process.env.NODE_ENV === "production";
  const maxAge = cardCookieMaxAge(policy);
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure, maxAge, path: "/" });
  // Lets the static /find know there's a saved card to load (see lib/session-flag.ts).
  res.cookies.set(SESSION_FLAG_COOKIE, "1", { sameSite: "lax", secure, maxAge, path: "/" });
}
