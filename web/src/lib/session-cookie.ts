import "server-only";
import type { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_FLAG_COOKIE } from "./data";
import { CARD_COOKIE_MAX_AGE } from "./session-flag";


/** Signs the browser in to a card: the httpOnly token, plus the readable flag the static /find checks. */
export function setSessionCookies(res: NextResponse, token: string) {
  const secure = process.env.NODE_ENV === "production";
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure, maxAge: CARD_COOKIE_MAX_AGE, path: "/" });
  // Lets the static /find know there's a saved card to load (see lib/session-flag.ts).
  res.cookies.set(SESSION_FLAG_COOKIE, "1", { sameSite: "lax", secure, maxAge: CARD_COOKIE_MAX_AGE, path: "/" });
}
