import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { t } from "@/lib/copy";
import { SESSION_COOKIE, linkOwner, sessionTokenForLink, userForToken } from "@/lib/data";
import { errorPage } from "@/lib/error-page";
import { confirmFromEmailLink } from "@/lib/notify";
import { RETRY_AFTER_SECONDS, isOutage } from "@/lib/retry";
import { setSessionCookies } from "@/lib/session-cookie";
import { recordVisit } from "@/lib/visits";

const NOINDEX_HEADERS = { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

/**
 * A sign-in link: the card's own private link, or the button in a match email. If this browser is
 * already signed in to a different card, it asks first (switchPage), so a link someone sends can't
 * quietly swap the visitor onto the sender's card. The answer comes back as a POST.
 */
export async function GET(req: Request, ctx: RouteContext<"/r/[token]">) {
  const { token } = await ctx.params;
  return signIn(req, token, true);
}

export async function POST(req: Request, ctx: RouteContext<"/r/[token]">) {
  const { token } = await ctx.params;
  // The "open this card" button. Only from this site, or a page elsewhere could press it for you.
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403, headers: NOINDEX_HEADERS });
  return signIn(req, token, false);
}

// A sandboxed or privacy-mode page sends `Origin: null`, which isn't a URL: that's a refusal, not a 500.
function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function signIn(req: Request, token: string, askFirst: boolean) {
  let session, owner, policy;
  try {
    owner = await linkOwner(token);
    if (!owner) return NextResponse.redirect(new URL("/", req.url), { status: 307, headers: NOINDEX_HEADERS });
    if (askFirst) {
      const current = (await cookies()).get(SESSION_COOKIE)?.value;
      const me = current && current !== token ? await userForToken(current) : null;
      if (me && me.id !== owner.user_id) return switchPage();
    }
    session = await sessionTokenForLink(token);
    // For how long the cookie lasts (lib/policy.ts). Gone meanwhile: the redirect below handles it.
    policy = session ? (await userForToken(session))?.policy : undefined;
  } catch (err) {
    // Not a redirect to /, which is what an invalid link gets: this link may well be valid, but it
    // can't be checked, so the page doesn't say either way.
    console.error("private link lookup failed", err);
    // Anything else (a bug, a bad query) fails the same way on every retry, so it isn't an outage.
    if (!isOutage(err)) return errorPage(500, t.outage.title, t.outage.body, NOINDEX_HEADERS);
    return errorPage(503, t.outage.linkTitle, t.outage.linkBody, { ...NOINDEX_HEADERS, "Retry-After": String(RETRY_AFTER_SECONDS) });
  }
  // Gone between the two lookups (deleted, or the email link just expired).
  if (!session || !policy) return NextResponse.redirect(new URL("/", req.url), { status: 303, headers: NOINDEX_HEADERS });
  await confirmFromEmailLink(token); // a match email's button: its address is confirmed (never throws)
  // Only a match email's button expires, so this marks the day's visit as coming from an email.
  if (owner?.expires) recordVisit(owner.user_id, "email");

  // 303 so the POST from the switch page lands on /matches as a GET.
  const res = NextResponse.redirect(new URL("/matches", req.url), { status: askFirst ? 307 : 303, headers: NOINDEX_HEADERS });
  setSessionCookies(res, session, policy);
  return res;
}

// Static copy only, never the token: the form posts back to this same URL.
function switchPage() {
  const s = t.switchCard;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(s.title)}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121212;color:#fff;font-family:system-ui,sans-serif;padding:16px;box-sizing:border-box}
main{max-width:32rem;border-radius:16px;padding:28px;background:linear-gradient(135deg,#3b1d6e,#7b2ff7,#c23cc9)}
h1{margin:0 0 12px;font-size:1.75rem;font-weight:900;letter-spacing:-.02em}
p{margin:0 0 24px;font-size:1.05rem;line-height:1.5}
form{display:inline}
a,button{display:inline-block;margin:0 12px 8px 0;padding:12px 28px;border:0;border-radius:999px;font:inherit;font-weight:700;text-decoration:none;cursor:pointer}
.p{background:#1ed760;color:#000}.g{color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.4)}
</style></head>
<body><main><h1>${esc(s.title)}</h1><p>${esc(s.body)}</p>
<form method="post"><button class="p">${esc(s.confirm)}</button></form><a class="g" href="/matches" rel="noreferrer">${esc(s.keep)}</a></main></body></html>`;
  // same-origin, not no-referrer: under no-referrer browsers send `Origin: null` with the form's POST,
  // which the check above has to refuse, so the button never worked. same-origin still keeps the
  // token in this URL from ever reaching another site.
  const headers = { ...NOINDEX_HEADERS, "Referrer-Policy": "same-origin", "Content-Type": "text/html; charset=utf-8" };
  return new Response(html, { status: 200, headers });
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
