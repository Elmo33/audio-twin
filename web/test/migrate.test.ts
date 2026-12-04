import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => {}),
}));

const { sql } = await import("@/lib/db");
const { hashToken } = await import("@/lib/data");
const { mintHandoff } = await import("@/lib/handoff");
const { GET } = await import("@/app/migrate/route");

const OLD = "https://audio-twin.vercel.app";
const NEW = "https://www.audiotwinapp.com";

async function makeUser(token: string) {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias, contact, is_adult, campaign)
    VALUES (${hashToken(token)}, 'migrate-test', null, true, 'direct') RETURNING id`;
  return u.id;
}

const get = (url: string, cookie?: string) =>
  GET(new NextRequest(url, { headers: { host: new URL(url).host, ...(cookie ? { cookie } : {}) } }));

const cookieValue = (res: Response, name: string) =>
  res.headers
    .getSetCookie()
    .find((c) => c.startsWith(`${name}=`))
    ?.split(";")[0]
    .slice(name.length + 1);

beforeEach(async () => {
  await sql`DELETE FROM users WHERE alias = 'migrate-test'`;
});
afterAll(async () => {
  await sql`DELETE FROM users WHERE alias = 'migrate-test'`;
});

function expectPrivate(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  expect(res.headers.get("vary")).toContain("Cookie");
}

describe("/migrate on the old host", () => {
  it("without a card, goes to the new /matches instead of a 404", async () => {
    const res = await get(`${OLD}/migrate`);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${NEW}/matches`);
    expectPrivate(res);
  });

  it("with an unknown cookie, does the same", async () => {
    const res = await get(`${OLD}/migrate`, "twin_token=nope");
    expect(res.headers.get("location")).toBe(`${NEW}/matches`);
  });

  it("swaps a valid cookie for a one-time code, never putting the real token in the URL", async () => {
    await makeUser("legacy-secret-token");
    const res = await get(`${OLD}/migrate`, "twin_token=legacy-secret-token");
    expect(res.status).toBe(303);
    const loc = res.headers.get("location")!;
    expect(loc.startsWith(`${NEW}/migrate?h=`)).toBe(true);
    expect(loc).not.toContain("legacy-secret-token");
    expect(res.headers.getSetCookie()).toEqual([]);
    expectPrivate(res);
  });
});

describe("/migrate end to end", () => {
  it("signs the new host in to the same card with a fresh token, and the code works once", async () => {
    const id = await makeUser("legacy-e2e");
    const step1 = await get(`${OLD}/migrate`, "twin_token=legacy-e2e");
    const step2 = await get(step1.headers.get("location")!);
    expect(step2.status).toBe(307);
    expect(step2.headers.get("location")).toBe(`${NEW}/matches`);
    expectPrivate(step2);
    const token = cookieValue(step2, "twin_token")!;
    expect(token).toBeTruthy();
    expect(token).not.toBe("legacy-e2e");
    expect(cookieValue(step2, "twin_has_card")).toBe("1");
    const [s] = await sql`SELECT user_id FROM sessions WHERE token_hash = ${hashToken(token)}`;
    expect(s.user_id).toBe(id);

    const replay = await get(step1.headers.get("location")!);
    expect(replay.headers.getSetCookie()).toEqual([]);
  });

  it("an expired code signs in nobody", async () => {
    const id = await makeUser("legacy-expired");
    const code = await mintHandoff(id);
    await sql`UPDATE handoffs SET expires_at = now() - interval '1 second' WHERE token_hash = ${hashToken(code)}`;
    const res = await get(`${NEW}/migrate?h=${code}`);
    expect(res.headers.get("location")).toBe(`${NEW}/matches`);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("keeps an existing session on the new host instead of swapping cards", async () => {
    const oldId = await makeUser("legacy-old-card");
    await makeUser("new-host-card");
    const code = await mintHandoff(oldId);
    const res = await get(`${NEW}/migrate?h=${code}`, "twin_token=new-host-card");
    expect(res.headers.get("location")).toBe(`${NEW}/matches`);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("without a code on the new host, just goes to /matches", async () => {
    const res = await get(`${NEW}/migrate`);
    expect(res.headers.get("location")).toBe(`${NEW}/matches`);
  });
});
