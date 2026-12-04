import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const req = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (req.cookies.has(name) ? { value: req.cookies.get(name) } : undefined) }),
}));

const { sql } = await import("@/lib/db");
const { SESSION_COOKIE, hashToken, userForToken } = await import("@/lib/data");
const { GET, POST } = await import("@/app/r/[token]/route");

const ALIAS = "sign-in-link-test";

async function card() {
  const token = randomBytes(12).toString("base64url");
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias) VALUES (${hashToken(token)}, ${ALIAS}) RETURNING id`;
  return { id, token };
}

const open = (token: string, init?: RequestInit) =>
  (init?.method === "POST" ? POST : GET)(new Request(`http://localhost/r/${token}`, init), {
    params: Promise.resolve({ token }),
  } as RouteContext<"/r/[token]">);

const sessionFrom = (res: Response) => res.headers.get("set-cookie")?.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1];

describe("sign-in links", () => {
  beforeEach(() => req.cookies.clear());
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
    await sql.end();
  });

  it("signs a browser without a card straight in", async () => {
    const mine = await card();
    const res = await open(mine.token);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toMatch(/\/matches$/);
    expect(sessionFrom(res)).toBe(mine.token);
  });

  it("asks before swapping a signed-in browser onto someone else's card, and doesn't sign in yet", async () => {
    const [mine, theirs] = [await card(), await card()];
    req.cookies.set(SESSION_COOKIE, mine.token);
    const res = await open(theirs.token);
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
    const html = await res.text();
    expect(html).toContain('<form method="post">');
    expect(html).not.toContain(theirs.token);
    // Under no-referrer, browsers send the form's POST with `Origin: null` and the button can't work.
    expect(res.headers.get("referrer-policy")).toBe("same-origin");
    // ...so the "keep" link must not hand this page's URL (and its token) to /matches as the referrer.
    expect(html).toContain('<a class="g" href="/matches" rel="noreferrer">');
  });

  it("switches on the page's own POST, but not on one from another site", async () => {
    const [mine, theirs] = [await card(), await card()];
    req.cookies.set(SESSION_COOKIE, mine.token);
    const forged = await open(theirs.token, { method: "POST", headers: { origin: "https://evil.example", host: "localhost" } });
    expect(forged.status).toBe(403);
    expect(forged.headers.get("set-cookie")).toBeNull();
    // A sandboxed page sends the literal `null`: refused, not a crash.
    const opaque = await open(theirs.token, { method: "POST", headers: { origin: "null", host: "localhost" } });
    expect(opaque.status).toBe(403);

    const ok = await open(theirs.token, { method: "POST", headers: { origin: "http://localhost", host: "localhost" } });
    expect(ok.status).toBe(303);
    expect((await userForToken(sessionFrom(ok)!))?.id).toBe(theirs.id);
  });

  it("doesn't ask when the link is for the card the browser already has", async () => {
    const mine = await card();
    const extra = randomBytes(12).toString("base64url");
    await sql`INSERT INTO sessions (token_hash, user_id) VALUES (${hashToken(extra)}, ${mine.id})`;
    req.cookies.set(SESSION_COOKIE, extra);
    expect((await open(mine.token)).status).toBe(307);
  });
});
