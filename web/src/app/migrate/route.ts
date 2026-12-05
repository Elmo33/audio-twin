import { NextResponse, connection, type NextRequest } from "next/server";
import { t } from "@/lib/copy";
import { SESSION_COOKIE, userForToken } from "@/lib/data";
import { errorPage } from "@/lib/error-page";
import { mintHandoff, redeemHandoff } from "@/lib/handoff";
import { RETRY_AFTER_SECONDS, isOutage } from "@/lib/retry";
import { setSessionCookies } from "@/lib/session-cookie";
import { LEGACY_HOST, PUBLIC_ORIGIN } from "@/lib/site";

// Every answer depends on the cookie, and the step-1 redirect carries a one-time code.
const HEADERS = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  Vary: "Cookie",
  "X-Robots-Tag": "noindex, nofollow",
};

const redirect = (url: string | URL, status = 307) => NextResponse.redirect(url, { status, headers: HEADERS });

/**
 * Moves a card saved on the old audio-twin.vercel.app address to the custom domain. The browser keeps
 * that card's httpOnly twin_token cookie on the old host only, so the custom domain can't see it.
 *
 * 1. On the old host (excluded from next.config.ts's catch-all redirect, so the cookie arrives here):
 *    swap the cookie for a short-lived, single-use hand-off code and send the browser on with it.
 * 2. On the custom domain: redeem the code for a fresh sign-in token and land on /matches.
 *
 * The card's own long-lived token never appears in a URL, a Location header or a log. Anyone without
 * a saved card on either side just lands on /matches, so a stray click never sees a 404.
 */
export async function GET(req: NextRequest) {
  // Per request, never prerendered. Outside the try, so the build's prerender bail-out isn't caught.
  await connection();
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host).toLowerCase();
  try {
    return host === LEGACY_HOST ? await fromLegacyHost(req) : await onNewHost(req);
  } catch (err) {
    console.error("card migration failed", err);
    if (!isOutage(err)) return errorPage(500, t.outage.title, t.outage.body, HEADERS);
    return errorPage(503, t.outage.linkTitle, t.outage.linkBody, {
      ...HEADERS,
      "Retry-After": String(RETRY_AFTER_SECONDS),
    });
  }
}

async function fromLegacyHost(req: NextRequest) {
  const matches = `${PUBLIC_ORIGIN}/matches`;
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const user = token ? await userForToken(token) : null;
  if (!user) return redirect(matches);
  // The old cookie stays put, so if anything goes wrong on the other side the same link works again.
  const code = await mintHandoff(user.id);
  return redirect(`${PUBLIC_ORIGIN}/migrate?h=${encodeURIComponent(code)}`, 303);
}

async function onNewHost(req: NextRequest) {
  const matches = new URL("/matches", req.url);
  const code = req.nextUrl.searchParams.get("h");
  if (!code) return redirect(matches);
  // Already signed in here (say they made a new card after the move): keep that session rather than
  // silently swapping cards. The unused code expires on its own.
  const current = req.cookies.get(SESSION_COOKIE)?.value;
  if (current && (await userForToken(current))) return redirect(matches);

  const token = await redeemHandoff(code);
  const res = redirect(matches);
  const user = token ? await userForToken(token) : null;
  if (token && user) setSessionCookies(res, token, user.policy);
  return res;
}
