import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Submission } from "@/lib/types";

// submitProfiles reads the client address and cookies from the request.
const req = vi.hoisted(() => ({ cookies: new Map<string, { value: string; maxAge?: number }>() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.77" }),
  cookies: async () => ({
    get: (name: string) => req.cookies.get(name),
    set: (name: string, value: string, o?: { maxAge?: number }) => void req.cookies.set(name, { value, maxAge: o?.maxAge }),
    delete: (name: string) => void req.cookies.delete(name),
  }),
}));

const { sql } = await import("@/lib/db");
const { SESSION_COOKIE, hashToken } = await import("@/lib/data");
const { purgeExpired } = await import("@/lib/retention");
const { goBackTo60Days, keepCard, keptCard, policyFromForm, setNews } = await import("@/lib/policy");
const { saveNotifyEmail, getNotify } = await import("@/lib/notify");
const { saveVisit } = await import("@/lib/visits");
const { submitProfiles } = await import("@/lib/submit");
const { matchEmail } = await import("@/lib/email-template");

const ALIAS = "policy-test";
const CITY = 990202;
const DAY = 86_400;

async function card({ policy = 1, days = 0, seenDaysAgo = null as number | null } = {}) {
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias, policy, created_at, last_seen_at)
    VALUES (${hashToken(randomBytes(12).toString("base64url"))}, ${ALIAS}, ${policy},
      now() - make_interval(days => ${days}),
      ${seenDaysAgo == null ? null : sql`now() - make_interval(days => ${seenDaysAgo})`})
    RETURNING id`;
  return id;
}
const policyOf = async (id: string) => (await sql<{ policy: number }[]>`SELECT policy FROM users WHERE id = ${id}`)[0]?.policy;
const exists = async (id: string) => (await sql`SELECT 1 FROM users WHERE id = ${id}`).length === 1;

describe("privacy policy versions", () => {
  beforeAll(async () => {
    await sql`
      INSERT INTO cities (id, name, ascii_name, country, geog)
      VALUES (${CITY}, 'Policyville', 'Policyville', 'US', ST_MakePoint(0, 0)::geography)
      ON CONFLICT (id) DO NOTHING`;
  });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
    await sql`DELETE FROM cities WHERE id = ${CITY}`;
    await sql`DELETE FROM rate_limits WHERE key LIKE 'submit:%' AND window_start > now() - interval '1 hour'`;
    await sql.end();
  });

  it("deletes each card by its own policy", async () => {
    const v1Old = await card({ policy: 1, days: 61, seenDaysAgo: 1 }); // seen yesterday, but v1 counts from creation
    const v1New = await card({ policy: 1, days: 59 });
    const v2Active = await card({ policy: 2, days: 3 * 365, seenDaysAgo: 30 });
    const v2Idle = await card({ policy: 2, days: 3 * 365, seenDaysAgo: 25 * 31 });
    const v2NeverSeen = await card({ policy: 2, days: 61 });

    await purgeExpired();

    expect(await exists(v1Old)).toBe(false);
    expect(await exists(v1New)).toBe(true);
    expect(await exists(v2Active)).toBe(true);
    expect(await exists(v2Idle)).toBe(false);
    expect(await exists(v2NeverSeen)).toBe(true);
  });

  it("takes rows shared with a v2 card along when the v1 card goes", async () => {
    const [v1, v2] = [await card({ policy: 1, days: 61 }), await card({ policy: 2 })];
    await sql`INSERT INTO confirmations (from_user, to_user) VALUES (${v1}, ${v2}), (${v2}, ${v1})`;
    await sql`INSERT INTO dismissals (from_user, to_user) VALUES (${v2}, ${v1})`;

    await purgeExpired();

    expect(await sql`SELECT 1 FROM confirmations WHERE from_user = ${v2} OR to_user = ${v2}`).toHaveLength(0);
    expect(await sql`SELECT 1 FROM dismissals WHERE from_user = ${v2}`).toHaveLength(0);
  });

  it("shows v2-only views nothing that refers to a v1 card", async () => {
    const [v1, a, b] = [await card({ policy: 1 }), await card({ policy: 2 }), await card({ policy: 2 })];
    await sql`INSERT INTO dismissals (from_user, to_user) VALUES (${a}, ${v1}), (${a}, ${b})`;
    const rows = await sql<{ to_user: string }[]>`SELECT to_user FROM v2.dismissals WHERE from_user = ${a}`;
    expect(rows.map((r) => r.to_user)).toEqual([b]);
    expect(await sql`SELECT 1 FROM v2.users WHERE id = ${v1}`).toHaveLength(0);
  });

  it("moves a v1 card to v2 with a consent record, and back", async () => {
    const id = await card({ policy: 1, days: 10 });
    expect(await keepCard(id)).toBe(true);
    expect(await policyOf(id)).toBe(2);
    expect(await keptCard(id)).toEqual({ old: false });
    expect(await keepCard(id)).toBe(false); // already v2

    expect(await goBackTo60Days(id)).toBe("v1");
    expect(await policyOf(id)).toBe(1);
    expect(await keptCard(id)).toBeNull();
    const [c] = await sql`SELECT withdrawn_at FROM consents WHERE user_id = ${id} AND kind = 'keep_card'`;
    expect(c.withdrawn_at).not.toBeNull();
  });

  it("deletes a kept card that's past 60 days when it goes back", async () => {
    const id = await card({ policy: 1, days: 61 });
    await keepCard(id);
    expect(await keptCard(id)).toEqual({ old: true });
    expect(await goBackTo60Days(id)).toBe("deleted");
    expect(await exists(id)).toBe(false);
  });

  it("never lets a card made under v2 go back", async () => {
    const id = await card({ policy: 2, days: 90 });
    expect(await goBackTo60Days(id)).toBeNull();
    expect(await policyOf(id)).toBe(2);
  });

  it("gives news emails only to v2 cards, and stops them with match emails", async () => {
    const [v1, v2] = [await card({ policy: 1 }), await card({ policy: 2 })];
    for (const id of [v1, v2]) {
      await saveNotifyEmail(sql, id, `${id}@example.com`, "direct");
      await setNews(sql, id, true);
    }
    expect((await getNotify(v1))?.news).toBe(false);
    expect((await getNotify(v2))?.news).toBe(true);

    await saveNotifyEmail(sql, v2, null, "direct");
    await saveNotifyEmail(sql, v2, `${v2}@example.com`, "direct");
    expect((await getNotify(v2))?.news).toBe(false);
  });

  it("moves last_seen_at on the day's first visit only", async () => {
    const id = await card({ policy: 2, days: 400, seenDaysAgo: 300 });
    await saveVisit(id, "site");
    const [first] = await sql<{ t: Date }[]>`SELECT last_seen_at AS t FROM users WHERE id = ${id}`;
    expect(Date.now() - first.t.getTime()).toBeLessThan(60_000);
    await sql`UPDATE users SET last_seen_at = now() - interval '5 days' WHERE id = ${id}`;
    await saveVisit(id, "site"); // same day: no write
    const [again] = await sql<{ old: boolean }[]>`
      SELECT last_seen_at < now() - interval '4 days' AS old FROM users WHERE id = ${id}`;
    expect(again.old).toBe(true);
  });

  it("saves a new card under the policy the form showed, and sizes the cookie by it", async () => {
    const profile = {
      city: { id: CITY, name: "Policyville", country: "US" }, age: 25, star_sign: "Leo", listens: "Evening",
      joined_month: 3, joined_year: 2015, artist_a: "A", artist_b: "B",
    };
    const form = (extra: Partial<Submission>) =>
      ({ twin: profile, me: profile, alias: ALIAS, consent: true, isAdult: false, ...extra }) as unknown as Submission;

    for (const [sent, want, maxAge] of [[2, 2, 365 * DAY], [undefined, 1, 60 * DAY], [7, 1, 60 * DAY]] as const) {
      req.cookies = new Map();
      expect(await submitProfiles(form({ policy: sent }))).toBeNull();
      const token = req.cookies.get(SESSION_COOKIE)!;
      expect(token.maxAge).toBe(maxAge);
      const [row] = await sql<{ policy: number; seen: boolean }[]>`
        SELECT policy, last_seen_at IS NOT NULL AS seen FROM users WHERE token_hash = ${hashToken(token.value)}`;
      expect(row).toEqual({ policy: want, seen: true });
    }

    // Editing keeps the card's own policy, whatever the form says.
    expect(await submitProfiles(form({ policy: 2 }))).toBeNull();
    const [edited] = await sql<{ policy: number }[]>`
      SELECT policy FROM users WHERE token_hash = ${hashToken(req.cookies.get(SESSION_COOKIE)!.value)}`;
    expect(edited.policy).toBe(1);
  });

  it("reads only an exact 2 from the form as v2", () => {
    expect(policyFromForm(2)).toBe(2);
    for (const v of [1, "2", null, undefined, 3]) expect(policyFromForm(v)).toBe(1);
  });

  it("words the email footer by the card's policy", () => {
    const base = { twins: 1, cousins: 0, once: false, perfect: false, unconfirmed: false, signInUrl: "https://s/r/x", stopUrl: "https://s/u/x" };
    const v1 = matchEmail({ ...base, policy: 1 });
    const v2 = matchEmail({ ...base, policy: 2 });
    expect(v1.text).toContain("Cards are deleted after 60 days");
    expect(v1.text).toContain("3 in all");
    expect(v2.text).toContain("Your card stays while you use Audio Twin");
    expect(v2.text).not.toContain("60 days");
  });
});
