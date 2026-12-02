import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { SESSION_COOKIE, hashToken } from "@/lib/data";

export async function GET(_req: Request, ctx: RouteContext<"/r/[token]">) {
  const { token } = await ctx.params;
  const [user] = await sql`SELECT id FROM users WHERE token_hash = ${hashToken(token)}`;
  if (!user) redirect("/");

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  redirect("/matches");
}
