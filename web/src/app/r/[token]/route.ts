import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { SESSION_COOKIE, hashToken } from "@/lib/data";

const NOINDEX_HEADERS = { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export async function GET(req: Request, ctx: RouteContext<"/r/[token]">) {
  const { token } = await ctx.params;
  const [user] = await sql`SELECT id FROM users WHERE token_hash = ${hashToken(token)}`;
  if (!user) return NextResponse.redirect(new URL("/", req.url), { status: 307, headers: NOINDEX_HEADERS });

  const res = NextResponse.redirect(new URL("/matches", req.url), { status: 307, headers: NOINDEX_HEADERS });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  return res;
}
