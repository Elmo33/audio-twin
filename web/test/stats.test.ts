import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { scoreMatch, isPerfect } from "@/lib/match";
import { getProfiles } from "@/lib/data";
import { confirmPair } from "@/lib/pairs";
import { findPerfectPairs, oneIn } from "@/lib/stats";

const CITIES = [
  { id: 994001, name: "Valencia", country: "ES", lat: 39.47, lon: -0.38 },
  { id: 994002, name: "Sagunto", country: "ES", lat: 39.68, lon: -0.27 }, // ~25 km
  { id: 994003, name: "Bilbao", country: "ES", lat: 43.26, lon: -2.93 }, // ~470 km
];

type Fields = Record<string, string | number | null>;

async function makeUser(twin: Fields, me: Fields, meCity = 994001): Promise<string> {
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias) VALUES (${randomUUID()}, 'stats-test') RETURNING id`;
  const blank = Object.fromEntries([...Object.keys(twin), ...Object.keys(me)].map((k) => [k, null]));
  await sql`INSERT INTO profiles ${sql([
    { ...blank, user_id: id, kind: "twin", city_id: 994002, ...twin },
    { ...blank, user_id: id, kind: "me", city_id: meCity, ...me },
  ])}`;
  return id;
}

const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

describe("perfect pairs across the site", () => {
  beforeAll(async () => {
    for (const c of CITIES) {
      await sql`
        INSERT INTO cities (id, name, ascii_name, country, geog)
        VALUES (${c.id}, ${c.name}, ${c.name}, ${c.country}, ST_MakePoint(${c.lon}, ${c.lat})::geography)
        ON CONFLICT (id) DO NOTHING`;
    }
  });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = 'stats-test'`;
    await sql`DELETE FROM cities WHERE id = ANY(${CITIES.map((c) => c.id)})`;
    await sql.end();
  });

  it("finds perfect pairs, tells met from waiting, and skips near misses", async () => {
    const conn = { artist_a: "Sigur Rós", artist_b: "Björk", genre: "Art Pop", song: "Hoppípolla" };
    // A perfect pair that typed the artists differently (accents, order, a feat.).
    const a = await makeUser({ ...conn, age: 30, star_sign: "Leo" }, { age: 22, star_sign: "Aries" });
    const b = await makeUser(
      { ...conn, artist_a: "Bjork (Iceland)", artist_b: "Sigur Ros feat. Jónsi", age: 22, star_sign: "Aries" },
      { age: 30, star_sign: "Leo" },
    );
    // Another perfect pair that has confirmed.
    const conn2 = { artist_a: "Khruangbin", artist_b: "Men I Trust" };
    const c = await makeUser({ ...conn2, age: 41 }, { age: 35 });
    const d = await makeUser({ ...conn2, age: 35 }, { age: 41 });
    await confirmPair(c, d, "direct");
    await confirmPair(d, c, "direct");
    // Near misses: one card's age is off; and one who lives too far away.
    const conn3 = { artist_a: "Arca", artist_b: "Kelela" };
    const e = await makeUser({ ...conn3, age: 28 }, { age: 50 });
    const f = await makeUser({ ...conn3, age: 50 }, { age: 31 });
    const conn4 = { artist_a: "Burial", artist_b: "Four Tet" };
    const g = await makeUser({ ...conn4, age: 33 }, { age: 33 });
    const h = await makeUser({ ...conn4, age: 33 }, { age: 33 }, 994003);

    const found = new Map((await findPerfectPairs()).map((p) => [pairKey(p.a, p.b), p.met]));
    expect(found.get(pairKey(a, b))).toBe(false);
    expect(found.get(pairKey(c, d))).toBe(true);
    expect(found.has(pairKey(e, f))).toBe(false);
    expect(found.has(pairKey(g, h))).toBe(false);
  });

  it("agrees with the match page's scoring for every pair it reports", async () => {
    for (const p of await findPerfectPairs()) {
      const [x, y] = await Promise.all([getProfiles(p.a), getProfiles(p.b)]);
      const [{ d1, d2 }] = await sql<{ d1: number; d2: number }[]>`
        SELECT
          (SELECT ST_Distance(a.geog, b.geog) / 1000 FROM profiles pa JOIN cities a ON a.id = pa.city_id,
             profiles pb JOIN cities b ON b.id = pb.city_id
           WHERE pa.user_id = ${p.a} AND pa.kind = 'twin' AND pb.user_id = ${p.b} AND pb.kind = 'me') AS d1,
          (SELECT ST_Distance(a.geog, b.geog) / 1000 FROM profiles pa JOIN cities a ON a.id = pa.city_id,
             profiles pb JOIN cities b ON b.id = pb.city_id
           WHERE pa.user_id = ${p.b} AND pa.kind = 'twin' AND pb.user_id = ${p.a} AND pb.kind = 'me') AS d2`;
      expect(isPerfect(scoreMatch(x!.twin, x!.me, y!.twin, y!.me, d1, d2))).toBe(true);
    }
  });

  it("puts the odds as 1 in N people", () => {
    expect(oneIn({ searchers: 1000, met: 3, waiting: 21, perfectNow: 24, cousins: 0 })).toBe(21);
    expect(oneIn({ searchers: 10, met: 0, waiting: 0, perfectNow: 0, cousins: 0 })).toBeNull();
  });
});
