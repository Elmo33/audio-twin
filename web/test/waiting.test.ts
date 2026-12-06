import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { dropOwnCountryCities, ownCountryCity } from "./own-country";
import { countWaiting, type User } from "@/lib/data";
import { confirmPair } from "@/lib/pairs";

const CITIES = [
  { id: 992001, name: "Porto", country: "PT", lat: 41.15, lon: -8.61 },
  { id: 992002, name: "Braga", country: "PT", lat: 41.55, lon: -8.42 }, // ~50 km from Porto
];

type Fields = Record<string, string | number | null>;

async function makeUser(twin: Fields, me: Fields): Promise<User> {
  const token = randomUUID();
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias) VALUES (${token}, 'waiting-test') RETURNING id`;
  const blank = Object.fromEntries([...Object.keys(twin), ...Object.keys(me)].map((k) => [k, null]));
  await sql`INSERT INTO profiles ${sql([
    { ...blank, user_id: id, kind: "twin", city_id: 992002, ...twin },
    { ...blank, user_id: id, kind: "me", city_id: await ownCountryCity(sql, 992001), ...me },
  ])}`;
  return { id, alias: "waiting-test", contact: null, is_adult: false, policy: 1 as const, token };
}

// Everyone lives in Porto and their card says Braga, so all are in range of each other.
const connection = { artist_a: "Rosalía", artist_b: "Bad Bunny", genre: "Latin Pop" };
const aSelf = { age: 24, star_sign: "Aries" };
const bSelf = { age: 26, star_sign: "Virgo" };

describe("matches waiting on a person's yes", () => {
  beforeAll(async () => {
    for (const c of CITIES) {
      await sql`
        INSERT INTO cities (id, name, ascii_name, country, geog)
        VALUES (${c.id}, ${c.name}, ${c.name}, ${c.country}, ST_MakePoint(${c.lon}, ${c.lat})::geography)
        ON CONFLICT (id) DO NOTHING`;
    }
  });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = 'waiting-test'`;
    await dropOwnCountryCities(sql);
    await sql`DELETE FROM cities WHERE id = ANY(${CITIES.map((c) => c.id)})`;
    await sql.end();
  });

  it("counts a mutual match until the person confirms it", async () => {
    const a = await makeUser({ ...connection, ...bSelf }, aSelf);
    const b = await makeUser({ ...connection, ...aSelf }, bSelf);
    expect(await countWaiting(a)).toBe(1);
    await confirmPair(a.id, b.id, "direct");
    expect(await countWaiting(a)).toBe(0);
    expect(await countWaiting(b)).toBe(1); // a said yes, b hasn't yet
  });

  it("counts a possible twin who confirmed first, but not one who didn't", async () => {
    const a = await makeUser({ ...connection, age: 50, star_sign: "Leo" }, { age: 61, star_sign: "Taurus" });
    // Close but neither card fits: a's card has the wrong age for them, and theirs the wrong age for a.
    const eager = await makeUser({ ...connection, age: 70, star_sign: "Taurus" }, { age: 33, star_sign: "Leo" });
    const quiet = await makeUser({ ...connection, age: 70, star_sign: "Taurus" }, { age: 34, star_sign: "Leo" });
    expect(await countWaiting(a)).toBe(0);
    await confirmPair(eager.id, a.id, "direct");
    expect(await countWaiting(a)).toBe(1); // eager, not quiet
    await confirmPair(quiet.id, a.id, "direct");
    expect(await countWaiting(a)).toBe(2);
  });

  it("counts a one-way match: their card describes me, mine points to someone else", async () => {
    const a = await makeUser({ ...connection, age: 70, star_sign: "Leo" }, { age: 40, star_sign: "Gemini" });
    await makeUser({ artist_a: "Other", artist_b: "Artists", genre: "Latin Pop", age: 40, star_sign: "Gemini" }, { age: 22, star_sign: "Libra" });
    expect(await countWaiting(a)).toBe(1);
  });

  it("is zero for someone with no matches", async () => {
    const loner = await makeUser({ artist_a: "Nobody", artist_b: "Else", age: 80 }, { age: 18 });
    expect(await countWaiting(loner)).toBe(0);
  });
});
