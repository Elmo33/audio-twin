import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Submission } from "@/lib/types";

// submitProfiles reads the client address and cookies from the request. Each test sets its own.
const req = vi.hoisted(() => ({ ip: "", cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": `${req.ip}, 10.0.0.1` }),
  cookies: async () => ({
    get: (name: string) => (req.cookies.has(name) ? { value: req.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void req.cookies.set(name, value),
    delete: (name: string) => void req.cookies.delete(name),
  }),
}));

// Lets a test move the clock forward partway through a save, to run it past the save deadline.
const clock = vi.hoisted(() => ({ jumpOnCount: false, offset: 0 }));
vi.mock("@/lib/analytics", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/analytics")>();
  return {
    ...real,
    increment: async (...a: Parameters<typeof real.increment>) => {
      await real.increment(...a);
      if (clock.jumpOnCount) clock.offset = 60_000;
    },
  };
});

const { sql } = await import("@/lib/db");
const { SESSION_COOKIE, hashToken } = await import("@/lib/data");
const { submitProfiles } = await import("@/lib/submit");
const { isOutage } = await import("@/lib/retry");

const CITY = 990201;
const ALIAS = "submit-test";
const profile = (city: number) => ({
  city: { id: city, name: "Testville", country: "US" },
  age: 25,
  star_sign: "Leo",
  listens: "Evening",
  joined_month: 3,
  joined_year: 2015,
  artist_a: "A",
  artist_b: "B",
});
// Only what the form needs: the route hands submitProfiles untrusted JSON, so partial input is normal.
const card = (city = CITY) =>
  ({ twin: profile(city), me: profile(city), alias: ALIAS, consent: true, isAdult: false }) as unknown as Submission;

// Every address the tests use, so cleanup removes only their own rate-limit rows.
const ips = new Set<string>();

/** One new person: no session cookie. */
function newVisitor(ip: string) {
  req.ip = ip;
  req.cookies = new Map();
  ips.add(ip);
}
const users = async () => {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users WHERE alias = ${ALIAS}`;
  return n;
};
const cardsToday = async () => {
  const [row] = await sql<{ count: number }[]>`
    SELECT count FROM analytics_daily
    WHERE day = current_date AND event = 'card_submitted' AND campaign = 'direct'`;
  return row?.count ?? 0;
};

describe("saving a new card", () => {
  beforeAll(async () => {
    await sql`
      INSERT INTO cities (id, name, ascii_name, country, geog)
      VALUES (${CITY}, 'Testville', 'Testville', 'US', ST_MakePoint(0, 0)::geography)
      ON CONFLICT (id) DO NOTHING`;
  });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
    await sql`DELETE FROM cities WHERE id = ${CITY}`;
    const keys = [...ips].map((ip) => `submit:${hashToken(ip)}`);
    if (keys.length) await sql`DELETE FROM rate_limits WHERE key IN ${sql(keys)}`;
    await sql.end();
  });

  it("rolls back a save that runs past its deadline, as an outage", async () => {
    const realNow = Date.now.bind(Date);
    const now = vi.spyOn(Date, "now").mockImplementation(() => realNow() + clock.offset);
    clock.jumpOnCount = true;
    try {
      newVisitor("198.51.100.7");
      const before = await users();
      const err = await submitProfiles(card()).catch((e: unknown) => e);
      expect(isOutage(err)).toBe(true);
      expect(await users()).toBe(before);
      expect(req.cookies.size).toBe(0);
    } finally {
      clock.jumpOnCount = false;
      clock.offset = 0;
      now.mockRestore();
    }
  });

  describe("a retry with the same submission key", () => {
    const keyed = (submitKey: string, age = 25) =>
      ({ ...card(), me: { ...profile(CITY), age }, submitKey }) as unknown as Submission;
    const newKey = () => crypto.randomUUID().replaceAll("-", "");

    it("updates the card the first try saved and takes over its session", async () => {
      const key = newKey();
      newVisitor("198.51.100.8");
      expect(await submitProfiles(keyed(key))).toBeNull();
      const lost = req.cookies.get(SESSION_COOKIE)!;
      const before = await users();
      const cards = await cardsToday();

      newVisitor("198.51.100.8"); // the response, and so its cookie, never arrived
      expect(await submitProfiles(keyed(key, 31))).toBeNull();
      const token = req.cookies.get(SESSION_COOKIE)!;
      expect(token).not.toBe(lost);
      expect(await users()).toBe(before);
      expect(await cardsToday()).toBe(cards);
      const rows = await sql<{ token_hash: string; age: number }[]>`
        SELECT u.token_hash, p.age FROM users u JOIN profiles p ON p.user_id = u.id AND p.kind = 'me'
        WHERE u.submit_key_hash = ${hashToken(key)}`;
      expect(rows).toEqual([{ token_hash: hashToken(token), age: 31 }]);
    });

    it("saves one card when both tries run at once", async () => {
      const key = newKey();
      newVisitor("198.51.100.9");
      const before = await users();
      const results = await Promise.all([submitProfiles(keyed(key)), submitProfiles(keyed(key))]);
      expect(results).toEqual([null, null]);
      expect(await users()).toBe(before + 1);
    });

    it("starts a new card once the key has expired", async () => {
      const key = newKey();
      newVisitor("198.51.100.10");
      expect(await submitProfiles(keyed(key))).toBeNull();
      await sql`UPDATE users SET created_at = now() - interval '11 minutes' WHERE submit_key_hash = ${hashToken(key)}`;
      const before = await users();

      newVisitor("198.51.100.10");
      expect(await submitProfiles(keyed(key))).toBeNull();
      expect(await users()).toBe(before + 1);
      const [{ n }] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM users WHERE submit_key_hash = ${hashToken(key)} AND created_at > now() - interval '1 minute'`;
      expect(n).toBe(1); // the new card holds the key now, so its own retries still match
    });

    it("ignores a malformed key", async () => {
      newVisitor("198.51.100.11");
      const before = await users();
      expect(await submitProfiles(keyed("short"))).toBeNull();
      newVisitor("198.51.100.11");
      expect(await submitProfiles(keyed("short"))).toBeNull();
      expect(await users()).toBe(before + 2);
    });
  });
});
