import { NextResponse } from "next/server";
import { t } from "@/lib/copy";
import { sessionTokenForLink } from "@/lib/data";
import { errorPage } from "@/lib/error-page";
import { RETRY_AFTER_SECONDS, isOutage } from "@/lib/retry";
import { setSessionCookies } from "@/lib/session-cookie";

const NOINDEX_HEADERS = { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export async function GET(req: Request, ctx: RouteContext<"/r/[token]">) {
  const { token } = await ctx.params;
  let session;
  try {
    session = await sessionTokenForLink(token);
  } catch (err) {
    // Not a redirect to /, which is what an invalid link gets: this link may well be valid, but it
    // can't be checked, so the page doesn't say either way.
    console.error("private link lookup failed", err);
    // Anything else (a bug, a bad query) fails the same way on every retry, so it isn't an outage.
    if (!isOutage(err)) return errorPage(500, t.outage.title, t.outage.body, NOINDEX_HEADERS);
    return errorPage(503, t.outage.linkTitle, t.outage.linkBody, { ...NOINDEX_HEADERS, "Retry-After": String(RETRY_AFTER_SECONDS) });
  }
  if (!session) return NextResponse.redirect(new URL("/", req.url), { status: 307, headers: NOINDEX_HEADERS });

  const res = NextResponse.redirect(new URL("/matches", req.url), { status: 307, headers: NOINDEX_HEADERS });
  setSessionCookies(res, session);
  return res;
}
