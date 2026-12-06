import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { dropOwnCountryCities, ownCountryCities } from "./own-country";
import { KEEP_PER_RANKING, findCandidates, withoutDeleted, type User } from "@/lib/data";

const CITIES = [
  { id: 990001, name: "Springfield", country: "US", lat: 39.8, lon: -89.64 }, // Illinois
  { id: 990002, name: "Springfield", country: "US", lat: 37.21, lon: -93.29 }, // Missouri, ~350 km away
  { id: 990003, name: "Seattle", country: "US", lat: 47.61, lon: -122.33 },
  { id: 990004, name: "Miami", country: "US", lat: 25.77, lon: -80.19 },
  { id: 990005, name: "Chicago", country: "US", lat: 41.88, lon: -87.63 },
  { id: 990006, name: "Tacoma", country: "US", lat: 47.25, lon: -122.44 },
  { id: 990007, name: "Denver", country: "US", lat: 39.74, lon: -104.99 },
  { id: 990008, name: "Atlanta", country: "US", lat: 33.75, lon: -84.39 },
  { id: 990009, name: "Portland", country: "US", lat: 45.52, lon: -122.68 },
  { id: 990010, name: "Boston", country: "US", lat: 42.36, lon: -71.06 },
];

type Fields = Record<string, string | number | null>;
/** `realHome`: live in the fixture city itself, not a copy in a country of their own (see own-country.ts). */
type Person = { twinCity: number; meCity: number; twin?: Fields; me?: Fields; realHome?: boolean };

/** Inserts everyone in a few statements, so a test can fill a city with hundreds of people. */
async function makeUsers(people: Person[]): Promise<User[]> {
  const users = people.map(() => ({ token_hash: randomUUID(), alias: "cand-test" }));
  const ids = await sql<{ id: string; token_hash: string }[]>`
    INSERT INTO users ${sql(users)} RETURNING id, token_hash`;
  const idOf = new Map(ids.map((r) => [r.token_hash, r.id]));
  const blank = {
    age: null, star_sign: null, listens: null, joined_month: null, joined_year: null,
    artist_a: null, artist_b: null, shared_artists: null,
  };
  const copies = await ownCountryCities(sql, people.filter((p) => !p.realHome).map((p) => p.meCity));
  const homes = people.map((p) => (p.realHome ? p.meCity : copies.shift()!));
  const profiles = people.flatMap((p, i) => {
    const user_id = idOf.get(users[i].token_hash)!;
    return [
      { ...blank, user_id, kind: "twin", city_id: p.twinCity, ...(p.twin ?? { age: 25, joined_year: 2015 }) },
      { ...blank, user_id, kind: "me", city_id: homes[i], ...(p.me ?? { age: 25, joined_year: 2015 }) },
    ];
  });
  await sql`INSERT INTO profiles ${sql(profiles)}`;
  return users.map((u) => ({ id: idOf.get(u.token_hash)!, alias: u.alias, contact: null, is_adult: false, policy: 1 as const, token: u.token_hash }));
}

const makeUser = async (twinCity: number, meCity: number, twin?: Fields, me?: Fields, realHome = false) =>
  (await makeUsers([{ twinCity, meCity, twin, me, realHome }]))[0];

describe("candidate search", () => {
  beforeAll(async () => {
    for (const c of CITIES) {
      await sql`
        INSERT INTO cities (id, name, ascii_name, country, geog)
        VALUES (${c.id}, ${c.name}, ${c.name}, ${c.country}, ST_MakePoint(${c.lon}, ${c.lat})::geography)
        ON CONFLICT (id) DO NOTHING`;
    }
  });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = 'cand-test'`;
    await dropOwnCountryCities(sql);
    await sql`DELETE FROM cities WHERE id = ANY(${CITIES.map((c) => c.id)})`;
    await sql.end();
  });

  it("leaves cards under 18 out of matching both ways, and lets them back once fixed", async () => {
    const me = await makeUser(990007, 990008); // card says Denver, I live in Atlanta
    const adult = await makeUser(990008, 990007); // the real twin: lives in Denver, card says Atlanta
    const young = await makeUser(990008, 990007, undefined, { age: 17, joined_year: 2015 });
    const youngCard = await makeUser(990008, 990007, { age: 16, joined_year: 2015 });

    const ids = (await findCandidates(me)).map((c) => c.id);
    expect(ids).toContain(adult.id);
    expect(ids).not.toContain(young.id);
    expect(ids).not.toContain(youngCard.id);
    // and they get no matches of their own
    expect(await findCandidates(young)).toEqual([]);
    expect(await findCandidates(youngCard)).toEqual([]);

    // fixing the age brings the card back
    await sql`UPDATE profiles SET age = 25 WHERE user_id = ${young.id} AND kind = 'me'`;
    expect((await findCandidates(young)).map((c) => c.id)).toContain(me.id);
  });

  it("treats a same-named city on the card as a hit, even if it's the wrong Springfield", async () => {
    const me = await makeUser(990002, 990003); // card says Springfield MO, I live in Seattle
    // the city's own name and country matter here, so the real Springfield IL, not a copy
    const twin = await makeUser(990004, 990001, undefined, undefined, true); // lives in Springfield IL
    const stranger = await makeUser(990004, 990005); // lives in Chicago

    const ids = (await findCandidates(me)).map((c) => c.id);
    expect(ids).toContain(twin.id);
    expect(ids).not.toContain(stranger.id);
  });

  // Each test below uses its own pair of cities, far from the others', so their crowds don't mix.
  const card = { age: 31, star_sign: "Leo", listens: "Morning", joined_month: 4, joined_year: 2013, artist_a: "Bon Iver", artist_b: "Big Thief" };
  const self = { age: 27, star_sign: "Libra", joined_year: 2016 };

  it("keeps the real twin when a city holds more people than the search loads", async () => {
    // Each of these agrees with my card on one thing, so without ranking any of them could fill the list.
    const crowd = await makeUsers(
      Array.from({ length: KEEP_PER_RANKING * 2 + 100 }, () => ({
        twinCity: 990004, meCity: 990006, twin: {}, me: { star_sign: "Leo" },
      })),
    );
    const me = await makeUser(990006, 990004, card, self);
    const twin = await makeUser(990004, 990006, { ...self, joined_month: 9, listens: "Evening", artist_a: "big thief", artist_b: "Bon  Iver!" }, {
      age: 30, star_sign: "Leo", joined_year: 2013,
    });

    const found = await findCandidates(me);
    expect(found.length).toBeGreaterThanOrEqual(KEEP_PER_RANKING);
    expect(found.length).toBeLessThanOrEqual(KEEP_PER_RANKING * 2);
    expect(found[0].id).toBe(twin.id);
    expect(found[0].result.strong).toBe(true);
    expect(found[0].result.way).toBe("both");
    expect(crowd.map((c) => c.id)).toEqual(expect.arrayContaining([found[1].id]));
  });

  it("keeps a twin who mistyped both artists, behind a crowd that shares them", async () => {
    // Same artists as my card and nothing else to compare: each outranks the twin once artists count.
    await makeUsers(
      Array.from({ length: KEEP_PER_RANKING + 50 }, () => ({
        twinCity: 990008, meCity: 990007, twin: { artist_a: "Bon Iver", artist_b: "Big Thief" }, me: {},
      })),
    );
    const me = await makeUser(990007, 990008, card, self);
    const twin = await makeUser(990008, 990007, { ...self, joined_month: 9, listens: "Evening", artist_a: "Bonny Bear", artist_b: "Large Thief" }, {
      age: 31, star_sign: "Leo", joined_year: 2013,
    });

    expect((await findCandidates(me)).map((c) => c.id)).toContain(twin.id);
  });

  it("counts a card that names one of my artists twice as sharing one artist, not both", async () => {
    const me = await makeUser(990009, 990010, card, self);
    // The crowd shares one artist too, and edges ahead on listening time: only a full pair beats it.
    const crowd = { twinCity: 990010, meCity: 990009, twin: { artist_a: "Bon Iver", artist_b: "Else" }, me: { listens: "Morning" } };
    await makeUsers(Array.from({ length: KEEP_PER_RANKING * 2 }, () => crowd));
    const both = await makeUser(990010, 990009, { artist_a: "Big Thief", artist_b: "Bon Iver" }, {});
    const twice = await makeUser(990010, 990009, { artist_a: "Bon Iver", artist_b: "bon iver" }, {});

    const ids = (await findCandidates(me)).map((c) => c.id);
    expect(ids).toContain(both.id);
    expect(ids).not.toContain(twice.id);
  });

  it("drops people who deleted their card from a list cached before they did", async () => {
    const me = await makeUser(990003, 990004);
    const stays = await makeUser(990004, 990003);
    const leaves = await makeUser(990004, 990003);
    const cached = await findCandidates(me);
    expect(cached.map((c) => c.id)).toEqual(expect.arrayContaining([stays.id, leaves.id]));

    await sql`DELETE FROM users WHERE id = ${leaves.id}`;
    const ids = (await withoutDeleted(cached)).map((c) => c.id);
    expect(ids).toContain(stays.id);
    expect(ids).not.toContain(leaves.id);
    expect(await withoutDeleted([])).toEqual([]);
  });
});
