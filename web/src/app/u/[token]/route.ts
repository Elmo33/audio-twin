import { connection } from "next/server";
import { t } from "@/lib/copy";
import { isEmailToken, stopByToken } from "@/lib/notify";

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "X-Robots-Tag": "noindex, nofollow",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

/**
 * The "stop these emails" link. Opening it only asks (mail scanners open links on their own, and
 * that mustn't unsubscribe anyone); the button posts back here. Mail apps' own unsubscribe button
 * posts here directly (List-Unsubscribe-Post, RFC 8058).
 */
export async function GET(_req: Request, ctx: RouteContext<"/u/[token]">) {
  await connection();
  const { token } = await ctx.params;
  const n = t.notify;
  if (!(await isEmailToken(token))) return page(404, n.stopInvalidTitle, n.stopInvalidBody, home());
  return page(200, n.stopTitle, n.stopBody, `<form method="post"><button class="p">${esc(n.stopConfirm)}</button></form>`);
}

export async function POST(_req: Request, ctx: RouteContext<"/u/[token]">) {
  await connection();
  const { token } = await ctx.params;
  const n = t.notify;
  // Already stopped, or the card is gone: either way no more emails, so it says so.
  await stopByToken(token);
  return page(200, n.stoppedTitle, n.stoppedBody, `<a class="p" href="/matches">${esc(n.toMatches)}</a>${home()}`);
}

const home = () => `<a class="g" href="/">${esc(t.notify.home)}</a>`;

function page(status: number, title: string, body: string, actions: string) {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121212;color:#fff;font-family:system-ui,sans-serif;padding:16px;box-sizing:border-box}
main{max-width:32rem;border-radius:16px;padding:28px;background:linear-gradient(135deg,#3b1d6e,#7b2ff7,#c23cc9)}
h1{margin:0 0 12px;font-size:1.75rem;font-weight:900;letter-spacing:-.02em}
p{margin:0 0 24px;font-size:1.05rem;line-height:1.5}
form{display:inline}
a,button{display:inline-block;margin:0 12px 8px 0;padding:12px 28px;border:0;border-radius:999px;font:inherit;font-weight:700;text-decoration:none;cursor:pointer}
.p{background:#1ed760;color:#000}.g{color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.4)}
</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(body)}</p>${actions}</main></body></html>`;
  return new Response(html, { status, headers: HEADERS });
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
