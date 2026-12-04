import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// The session cookie the code under test sees.
const jar = vi.hoisted(() => ({ token: null as string | null }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (name === "twin_token" && jar.token ? { value: jar.token } : undefined),
  }),
}));
// connection() only marks a route as per-request; outside Next.js there is no request to wait for.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

import { sql } from "@/lib/db";
import { cronAuthorized } from "@/lib/cron";
import { computeCandidates, currentUser, getUserById, hashToken, withoutDeleted, type Candidate } from "@/lib/data";
import { confirmPair } from "@/lib/pairs";
import { RETENTION_DAYS, purgeExpired } from "@/lib/retention";

const { GET: privateLink } = await import("@/app/r/[token]/route");
const { GET: purgeRoute } = await import("@/app/api/cron/purge/route");

const CITIES = [
  { id: 995001, name: "Graz", country: "AT", lat: 47.07, lon: 15.44 },
  { id: 995002, name: "Leibnitz", country: "AT", lat: 46.78, lon: 15.54 }, // ~35 km from Graz
];
const ALIAS = "retention-test";

// Everyone lives in Graz and their card says Leibnitz, so all are in range of each other, and the
// ages and signs agree, so each is a candidate for the others. The artists differ per card (see
// makeUser): identical ones would make these perfect pairs, which stats.test.ts scores site-wide
// while this file is deleting them.
const card = { age: 30, star_sign: "Leo" };
const self = { age: 30, star_sign: "Leo" };

/** A saved card, `ageDays` old. Returns its id and session token. */
async function makeUser(ageDays = 0) {
  const token = randomUUID();
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias, contact, is_adult, created_at)
    VALUES (${hashToken(token)}, ${ALIAS}, '@someone', true, now() - make_interval(days => ${ageDays}))
    RETURNING id`;
  await sql`INSERT INTO profiles ${sql([
    { user_id: id, kind: "twin", city_id: 995002, artist_a: `A ${token}`, artist_b: `B ${token}`, ...card },
    // The same keys as the first row: a multi-row insert takes its columns from it.
    { user_id: id, kind: "me", city_id: 995001, artist_a: null, artist_b: null, ...self },
  ])}`;
  return { id, token };
}

const exists = async (id: string) => (await sql`SELECT 1 FROM users WHERE id = ${id}`).length === 1;
const fresh = () => makeUser(0);
const expired = () => makeUser(RETENTION_DAYS + 1);

const openLink = (token: string) =>
  privateLink(new Request(`http://localhost/r/${token}`), {
    params: Promise.resolve({ token }),
  } as RouteContext<"/r/[token]">);

beforeAll(async () => {
  for (const c of CITIES) {
    await sql`
      INSERT INTO cities (id, name, ascii_name, country, geog)
      VALUES (${c.id}, ${c.name}, ${c.name}, ${c.country}, ST_MakePoint(${c.lon}, ${c.lat})::geography)
      ON CONFLICT (id) DO NOTHING`;
  }
});
afterEach(async () => {
  jar.token = null;
  vi.unstubAllEnvs();
  await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
  await sql`DELETE FROM rate_limits WHERE key LIKE 'retention-test:%'`;
});
afterAll(async () => {
  await sql`DELETE FROM cities WHERE id = ANY(${CITIES.map((c) => c.id)})`;
  await sql.end();
});

describe("a card past its retention period, before the purge reaches it", () => {
  it("no longer signs its owner in, by cookie or by private link", async () => {
    const live = await fresh();
    const old = await expired();

    jar.token = live.token;
    expect((await currentUser())?.id).toBe(live.id);
    jar.token = old.token;
    expect(await currentUser()).toBeNull();

    const ok = await openLink(live.token);
    expect(new URL(ok.headers.get("location")!).pathname).toBe("/matches");
    expect(ok.headers.get("set-cookie")).toContain("twin_token=");
    // Same answer as a link that never existed.
    const gone = await openLink(old.token);
    expect(new URL(gone.headers.get("location")!).pathname).toBe("/");
    expect(gone.headers.get("set-cookie")).toBeNull();
  });

  it("isn't shown to anyone as a match, fresh or from a cached list", async () => {
    const me = await fresh();
    const live = await fresh();
    const old = await expired();

    const ids = (await computeCandidates(me.id)).map((c) => c.id);
    expect(ids).toContain(live.id);
    expect(ids).not.toContain(old.id);

    // A list cached while the card was still in date.
    const cached = [{ id: live.id }, { id: old.id }] as Candidate[];
    expect((await withoutDeleted(cached)).map((c) => c.id)).toEqual([live.id]);
  });

  it("doesn't give out its contact details", async () => {
    const live = await fresh();
    const old = await expired();
    expect((await getUserById(live.id))?.contact).toBe("@someone");
    expect(await getUserById(old.id)).toBeNull();
  });
});

describe("the purge", () => {
  it("deletes expired cards with everything attached, in batches, and leaves the rest", async () => {
    const live = await fresh();
    const almost = await makeUser(RETENTION_DAYS - 1);
    const old = await Promise.all([expired(), expired(), expired(), expired(), expired()]);
    // A confirmed pair between a live card and an expired one, in both column positions.
    await confirmPair(live.id, old[0].id, "direct");
    await confirmPair(old[0].id, live.id, "direct");
    await confirmPair(old[1].id, live.id, "direct");

    // Smaller than the number of expired cards, so it takes several rounds.
    const result = await purgeExpired({ batch: 2 });
    expect(result.users).toBeGreaterThanOrEqual(old.length);
    expect(result.done).toBe(true);

    for (const u of old) expect(await exists(u.id)).toBe(false);
    expect(await exists(live.id)).toBe(true);
    expect(await exists(almost.id)).toBe(true);

    const gone = old.map((u) => u.id);
    const [{ n }] = await sql<{ n: number }[]>`
      SELECT (SELECT count(*) FROM profiles WHERE user_id = ANY(${gone}))
           + (SELECT count(*) FROM confirmations WHERE from_user = ANY(${gone}) OR to_user = ANY(${gone}))
           + (SELECT count(*) FROM confirmed_pairs WHERE user_a = ANY(${gone}) OR user_b = ANY(${gone}))::int AS n`;
    expect(Number(n)).toBe(0);
    expect((await sql`SELECT 1 FROM profiles WHERE user_id = ${live.id}`).length).toBe(2);
  });

  it("deletes rate-limit rows older than a day and keeps current ones", async () => {
    await sql`
      INSERT INTO rate_limits (key, window_start, count) VALUES
        ('retention-test:old', now() - interval '25 hours', 3),
        ('retention-test:today', now() - interval '23 hours', 3)`;
    const result = await purgeExpired();
    expect(result.rateLimits).toBeGreaterThanOrEqual(1);
    const left = await sql<{ key: string }[]>`SELECT key FROM rate_limits WHERE key LIKE 'retention-test:%'`;
    expect(left.map((r) => r.key)).toEqual(["retention-test:today"]);
  });

  it("stops when its time is up and says there is more to do", async () => {
    const old = await expired();
    const result = await purgeExpired({ budgetMs: -1 });
    expect(result).toMatchObject({ users: 0, done: false });
    expect(await exists(old.id)).toBe(true);
  });
});

describe("the cron route", () => {
  const call = (authorization?: string) =>
    purgeRoute(new Request("http://localhost/api/cron/purge", { headers: authorization ? { authorization } : {} }));

  it("accepts only the scheduler's secret", () => {
    expect(cronAuthorized("Bearer s3cret", "s3cret")).toBe(true);
    expect(cronAuthorized("Bearer wrong", "s3cret")).toBe(false);
    expect(cronAuthorized("s3cret", "s3cret")).toBe(false);
    expect(cronAuthorized(null, "s3cret")).toBe(false);
    // No secret configured: nothing gets in, not even an empty or "undefined" token.
    expect(cronAuthorized("Bearer ", "")).toBe(false);
    expect(cronAuthorized("Bearer undefined", undefined)).toBe(false);
  });

  it("refuses callers without the secret and deletes nothing", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const old = await expired();

    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer nope")).status).toBe(401);
    expect(error).not.toHaveBeenCalled();

    // Not configured at all: refused too, and it says so in the logs.
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(401);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("CRON_SECRET"));

    expect(await exists(old.id)).toBe(true);
    error.mockRestore();
  });

  it("purges when called with the secret and reports counts only", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const old = await expired();
    vi.stubEnv("CRON_SECRET", "s3cret");

    const res = await call("Bearer s3cret");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["done", "rateLimits", "users"]);
    expect(body.users).toBeGreaterThanOrEqual(1);
    expect(await exists(old.id)).toBe(false);
    log.mockRestore();
  });
});
