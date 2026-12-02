import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { findCandidate, findCandidates, type User } from "@/lib/data";

const CITIES = [
  { id: 990001, name: "Springfield", country: "US", lat: 39.8, lon: -89.64 }, // Illinois
  { id: 990002, name: "Springfield", country: "US", lat: 37.21, lon: -93.29 }, // Missouri, ~350 km away
  { id: 990003, name: "Seattle", country: "US", lat: 47.61, lon: -122.33 },
  { id: 990004, name: "Miami", country: "US", lat: 25.77, lon: -80.19 },
  { id: 990005, name: "Chicago", country: "US", lat: 41.88, lon: -87.63 },
  { id: 990006, name: "Decatur", country: "US", lat: 39.84, lon: -88.95 }, // ~60 km from Springfield IL
];

async function makeUser(twinCity: number, meCity: number): Promise<User> {
  const token = randomUUID();
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias) VALUES (${token}, 'cand-test') RETURNING id`;
  for (const [kind, city] of [["twin", twinCity], ["me", meCity]] as const) {
    await sql`INSERT INTO profiles (user_id, kind, city_id, age, joined_year) VALUES (${id}, ${kind}, ${city}, 25, 2015)`;
  }
  return { id, alias: "cand-test", contact: null, is_adult: false, token };
}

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
    await sql`DELETE FROM cities WHERE id = ANY(${CITIES.map((c) => c.id)})`;
    await sql.end();
  });

  it("treats a same-named city on the card as a hit, even if it's the wrong Springfield", async () => {
    const me = await makeUser(990002, 990003); // card says Springfield MO, I live in Seattle
    const twin = await makeUser(990004, 990001); // lives in Springfield IL
    const stranger = await makeUser(990004, 990005); // lives in Chicago

    const ids = (await findCandidates(me)).map((c) => c.id);
    expect(ids).toContain(twin.id);
    expect(ids).not.toContain(stranger.id);
  });

  it("finds users within the radius of a different city, in either direction", async () => {
    const me = await makeUser(990001, 990003); // card says Springfield IL, I live in Seattle
    const nearCard = await makeUser(990004, 990006); // lives in Decatur, near my card's city
    const cardNearMe = await makeUser(990006, 990004); // card names Decatur, lives in Miami
    const ids = (await findCandidates(me)).map((c) => c.id);
    expect(ids).toContain(nearCard.id);
    expect(ids).not.toContain(cardNearMe.id);

    const local = await makeUser(990004, 990001); // card says Miami, lives in Springfield IL
    const localIds = (await findCandidates(local)).map((c) => c.id);
    expect(localIds).toContain(cardNearMe.id); // their card (Decatur) is near where local lives
  });

  it("looks up a single candidate the same way the list does", async () => {
    const me = await makeUser(990002, 990003);
    const twin = await makeUser(990004, 990001);
    const stranger = await makeUser(990004, 990005);

    const listed = (await findCandidates(me)).find((c) => c.id === twin.id);
    expect(await findCandidate(me, twin.id)).toEqual(listed);
    expect(await findCandidate(me, stranger.id)).toBeNull();
    expect(await findCandidate(me, me.id)).toBeNull();
    expect(await findCandidate(me, "not-a-uuid")).toBeNull();
  });
});
