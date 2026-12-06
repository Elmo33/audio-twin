import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { dropOwnCountryCities, ownCountryCity } from "./own-country";
import { computeCandidates, type User } from "@/lib/data";
import { confirmPair, dismissPair, getHidden, undismissPair } from "@/lib/pairs";
import { findPerfectPairs } from "@/lib/stats";

const CITIES = [
  { id: 995001, name: "Gdańsk", country: "PL", lat: 54.35, lon: 18.65 },
  { id: 995002, name: "Gdynia", country: "PL", lat: 54.52, lon: 18.53 }, // ~20 km
];

type Fields = Record<string, string | number | null>;

async function makeUser(twin: Fields, me: Fields): Promise<User> {
  const token = randomUUID();
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias) VALUES (${token}, 'dismiss-test') RETURNING id`;
  const blank = Object.fromEntries([...Object.keys(twin), ...Object.keys(me)].map((k) => [k, null]));
  await sql`INSERT INTO profiles ${sql([
    { ...blank, user_id: id, kind: "twin", city_id: 995002, ...twin },
    { ...blank, user_id: id, kind: "me", city_id: await ownCountryCity(sql, 995001), ...me },
  ])}`;
  return { id, alias: "dismiss-test", contact: null, is_adult: false, policy: 1 as const, token };
}

// Each card describes the other, and they share a genre: perfect twins.
const connection = { artist_a: "Daria Zawiałow", artist_b: "Dawid Podsiadło", genre: "Polish Indie" };
const aSelf = { age: 23, star_sign: "Gemini" };
const bSelf = { age: 29, star_sign: "Scorpio" };
const pair = async () => [await makeUser({ ...connection, ...bSelf }, aSelf), await makeUser({ ...connection, ...aSelf }, bSelf)];
const ids = async (u: User) => (await computeCandidates(u.id)).map((c) => c.id);
const key = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

describe("no, that's not my twin", () => {
  beforeAll(async () => {
    for (const c of CITIES) {
      await sql`
        INSERT INTO cities (id, name, ascii_name, country, geog)
        VALUES (${c.id}, ${c.name}, ${c.name}, ${c.country}, ST_MakePoint(${c.lon}, ${c.lat})::geography)
        ON CONFLICT (id) DO NOTHING`;
    }
  });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = 'dismiss-test'`;
    await dropOwnCountryCities(sql);
    await sql`DELETE FROM cities WHERE id = ANY(${CITIES.map((c) => c.id)})`;
    await sql.end();
  });

  it("hides them from my matches only, lists them as hidden, and can be undone", async () => {
    const [a, b] = await pair();
    expect(await ids(a)).toContain(b.id);

    expect(await dismissPair(a.id, b.id)).toBe(true);
    expect(await dismissPair(a.id, b.id)).toBe(false); // already stored
    expect(await ids(a)).not.toContain(b.id);
    expect(await ids(b)).toContain(a.id); // they aren't told, and still see me
    expect(await getHidden(a.id)).toEqual([{ id: b.id, alias: "dismiss-test" }]);
    expect(await getHidden(b.id)).toEqual([]);

    await undismissPair(a.id, b.id);
    expect(await ids(a)).toContain(b.id);
    expect(await getHidden(a.id)).toEqual([]);
  });

  it("takes back my own earlier yes, and nobody else's", async () => {
    const [a, b] = await pair();
    const [c] = await pair();
    await confirmPair(a.id, b.id, "direct"); // a changes their mind later
    await confirmPair(c.id, b.id, "direct"); // unrelated yes to b
    expect(await dismissPair(a.id, b.id)).toBe(true);
    const rows = await sql<{ from_user: string }[]>`SELECT from_user FROM confirmations WHERE to_user = ${b.id}`;
    expect(rows.map((r) => r.from_user)).toEqual([c.id]);
  });

  it("does nothing once both have said yes: contacts are already swapped", async () => {
    const [a, b] = await pair();
    await confirmPair(a.id, b.id, "direct");
    await confirmPair(b.id, a.id, "direct");
    expect(await dismissPair(a.id, b.id)).toBe(false);
    expect(await getHidden(a.id)).toEqual([]);
  });

  it("stops counting the pair as twins waiting on a yes, whoever said no", async () => {
    const [a, b] = await pair();
    await confirmPair(b.id, a.id, "direct"); // b said yes, a hasn't answered
    const before = new Set((await findPerfectPairs()).map((p) => key(p.a, p.b)));
    expect(before.has(key(a.id, b.id))).toBe(true);

    await dismissPair(a.id, b.id);
    const after = new Set((await findPerfectPairs()).map((p) => key(p.a, p.b)));
    expect(after.has(key(a.id, b.id))).toBe(false);
  });

  it("is removed with the card of whoever deletes their data", async () => {
    const [a, b] = await pair();
    await dismissPair(a.id, b.id);
    await sql`DELETE FROM users WHERE id = ${b.id}`;
    expect(await getHidden(a.id)).toEqual([]);
    const [row] = await sql`SELECT count(*)::int AS n FROM dismissals WHERE from_user = ${a.id}`;
    expect(row.n).toBe(0);
  });
});
