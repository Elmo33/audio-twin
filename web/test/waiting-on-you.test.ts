import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { candidateFor, findCandidates, waitingOnMe, type User } from "@/lib/data";
import { confirmPair, dismissPair } from "@/lib/pairs";

// Two cities far apart: nobody here is in anybody else's search, as with a one-way match
// where only the other person's list holds you.
const CITIES = [
  { id: 993001, name: "Tromsø", country: "NO", lat: 69.65, lon: 18.96 },
  { id: 993002, name: "Hobart", country: "AU", lat: -42.88, lon: 147.33 },
];

type Fields = Record<string, string | number | null>;

async function makeUser(me: Fields, twin: Fields, city: number): Promise<User> {
  const token = randomUUID();
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias) VALUES (${token}, 'waiting-you-test') RETURNING id`;
  await sql`INSERT INTO profiles ${sql([
    { user_id: id, kind: "twin", city_id: city, age: null, star_sign: null, ...twin },
    { user_id: id, kind: "me", city_id: city, age: null, star_sign: null, ...me },
  ])}`;
  return { id, alias: "waiting-you-test", contact: null, is_adult: true, policy: 2 as const, token };
}

describe("people who said yes to you from their own list", () => {
  beforeAll(async () => {
    for (const c of CITIES) {
      await sql`
        INSERT INTO cities (id, name, ascii_name, country, geog)
        VALUES (${c.id}, ${c.name}, ${c.name}, ${c.country}, ST_MakePoint(${c.lon}, ${c.lat})::geography)
        ON CONFLICT (id) DO NOTHING`;
    }
  });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = 'waiting-you-test'`;
    await sql`DELETE FROM cities WHERE id = ANY(${CITIES.map((c) => c.id)})`;
    await sql.end();
  });

  it("lists them and opens their match page, though they aren't in your list", async () => {
    const me = await makeUser({ age: 24, star_sign: "Aries" }, { age: 30, star_sign: "Leo" }, 993001);
    const them = await makeUser({ age: 30, star_sign: "Leo" }, { age: 24, star_sign: "Aries" }, 993002);
    expect((await findCandidates(me)).some((c) => c.id === them.id)).toBe(false);

    // Nobody has said anything: no page, nothing waiting.
    expect(await candidateFor(me, them.id)).toBeNull();
    expect(await waitingOnMe(me)).toEqual([]);

    await confirmPair(them.id, me.id, "direct", { kind: "cousin" });
    expect(await waitingOnMe(me)).toEqual([{ id: them.id, alias: "waiting-you-test", kind: "cousin" }]);
    const c = await candidateFor(me, them.id);
    expect(c?.id).toBe(them.id);
    expect(c?.twin.age).toBe(24);

    // Answered: no longer waiting, but the page stays open so both can see each other.
    await confirmPair(me.id, them.id, "direct", { kind: "cousin" });
    expect(await waitingOnMe(me)).toEqual([]);
    expect(await candidateFor(me, them.id)).not.toBeNull();
  });

  it("leaves out people you hid, cards under 18 and bad ids", async () => {
    const me = await makeUser({ age: 24 }, { age: 30 }, 993001);
    const hidden = await makeUser({ age: 30 }, { age: 24 }, 993002);
    const young = await makeUser({ age: 16 }, { age: 24 }, 993002);
    await confirmPair(hidden.id, me.id, "direct");
    await confirmPair(young.id, me.id, "direct");
    await dismissPair(me.id, hidden.id);

    expect(await waitingOnMe(me)).toEqual([]);
    expect(await candidateFor(me, hidden.id)).toBeNull();
    expect(await candidateFor(me, young.id)).toBeNull();
    expect(await candidateFor(me, "not-a-uuid")).toBeNull();
    expect(await candidateFor(me, me.id)).toBeNull();
  });
});
