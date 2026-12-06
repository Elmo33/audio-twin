import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { dropOwnCountryCities, ownCountryCity } from "./own-country";
import { computeCandidates, isPerfectMatch, scorePair, type User } from "@/lib/data";

const CITIES = [
  { id: 991001, name: "Lyon", country: "FR", lat: 45.76, lon: 4.84 },
  { id: 991002, name: "Grenoble", country: "FR", lat: 45.19, lon: 5.72 }, // ~95 km from Lyon
  { id: 991003, name: "Nice", country: "FR", lat: 43.7, lon: 7.27 },
];

type Fields = Record<string, string | number | null>;

// Each card is saved a few hours after the last, so no pair counts as made together (match.ts).
let hoursAgo = 0;

async function makeUser(twinCity: number, meCity: number, twin: Fields, me: Fields, made?: string): Promise<User> {
  const token = randomUUID();
  hoursAgo += 3;
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias, created_at)
    VALUES (${token}, 'perfect-test', coalesce(${made ?? null}::timestamptz, now() - make_interval(hours => ${hoursAgo})))
    RETURNING id`;
  // A multi-row insert needs the same columns on every row.
  const blank = Object.fromEntries([...Object.keys(twin), ...Object.keys(me)].map((k) => [k, null]));
  await sql`INSERT INTO profiles ${sql([
    { ...blank, user_id: id, kind: "twin", city_id: twinCity, ...twin },
    { ...blank, user_id: id, kind: "me", city_id: await ownCountryCity(sql, meCity), ...me },
  ])}`;
  return { id, alias: "perfect-test", contact: null, is_adult: false, policy: 1 as const, token };
}

// A's card describes B and B's card describes A; both cards share the connection screen.
const connection = { artist_a: "Bon Iver", artist_b: "Big Thief", genre: "Indie Folk", song: "Holocene", play_threshold: 50 };
const aSelf = { age: 29, star_sign: "Leo", joined_year: 2012, joined_month: 3 };
const bSelf = { age: 33, star_sign: "Pisces", joined_year: 2014, joined_month: 9 };

describe("perfect pair check on confirm", () => {
  beforeAll(async () => {
    for (const c of CITIES) {
      await sql`
        INSERT INTO cities (id, name, ascii_name, country, geog)
        VALUES (${c.id}, ${c.name}, ${c.name}, ${c.country}, ST_MakePoint(${c.lon}, ${c.lat})::geography)
        ON CONFLICT (id) DO NOTHING`;
    }
  });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = 'perfect-test'`;
    await dropOwnCountryCities(sql);
    await sql`DELETE FROM cities WHERE id = ANY(${CITIES.map((c) => c.id)})`;
    await sql.end();
  });

  it("counts a pair whose filled-in fields all agree, both ways and in range", async () => {
    const a = await makeUser(991002, 991001, { ...connection, ...bSelf }, aSelf); // B lives in Grenoble's range
    const b = await makeUser(991001, 991002, { ...connection, ...aSelf }, bSelf);
    expect(await isPerfectMatch(a, b.id)).toBe(true);
    expect(await isPerfectMatch(b, a.id)).toBe(true);
  });

  it("doesn't count a pair whose cards were made within an hour of each other", async () => {
    const at = "2026-12-03T10:00:00Z";
    const a = await makeUser(991002, 991001, { ...connection, ...bSelf }, aSelf, at);
    const b = await makeUser(991001, 991002, { ...connection, ...aSelf }, bSelf, "2026-12-03T10:12:00Z");
    expect((await scorePair(a.id, b.id))?.perfect).toBe(true); // they still see each other as twins
    expect(await isPerfectMatch(a, b.id)).toBe(false); // but it isn't counted as one the site found
  });

  it("scores a pair exactly as the full search does", async () => {
    const a = await makeUser(991002, 991001, { ...connection, ...bSelf, age: 40 }, aSelf);
    const b = await makeUser(991001, 991002, { ...connection, ...aSelf, age: 50 }, bSelf);
    const fromSearch = (await computeCandidates(a.id)).find((c) => c.id === b.id);
    expect(fromSearch).toBeDefined();
    expect(await scorePair(a.id, b.id)).toEqual(fromSearch!.result);
    expect(await isPerfectMatch(a, b.id)).toBe(false); // the age is wrong on both cards
  });

  it("counts a one-way pair: B's card describes A, A's card describes someone else", async () => {
    const a = await makeUser(991003, 991001, { artist_a: "Nils Frahm", artist_b: "Ólafur Arnalds", genre: "Indie Folk", age: 60, star_sign: "Leo" }, aSelf);
    const b = await makeUser(991001, 991002, { ...connection, ...aSelf }, bSelf);
    expect(await isPerfectMatch(a, b.id)).toBe(true);
    expect(await isPerfectMatch(b, a.id)).toBe(true);
  });

  it("isn't perfect when neither card's location is in range", async () => {
    const a = await makeUser(991002, 991001, { ...connection, ...bSelf }, aSelf);
    const b = await makeUser(991003, 991003, { ...connection, ...aSelf }, bSelf); // B lives in Nice, and their card says Nice
    expect(await isPerfectMatch(a, b.id)).toBe(false);
  });

  it("is false, not an error, when the other card no longer exists", async () => {
    const a = await makeUser(991002, 991001, { ...connection, ...bSelf }, aSelf);
    expect(await scorePair(a.id, randomUUID())).toBeNull();
    expect(await isPerfectMatch(a, randomUUID())).toBe(false);
  });
});
