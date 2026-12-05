import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { confirmPair } from "@/lib/pairs";
import { goBackTo60Days, keepCard, mayShareStory, storyOpen, type Policy } from "@/lib/policy";

const ALIAS = "story-optin-test";

async function makeUser(policy: Policy) {
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias, is_adult, policy) VALUES (${randomUUID()}, ${ALIAS}, true, ${policy}) RETURNING id`;
  return { id, policy };
}

describe("who can sign up to share their story (storyOpen)", () => {
  it("v1 waits for both yeses", () => {
    expect(storyOpen(1, "twin", false)).toBe(false);
    expect(storyOpen(1, "twin", true)).toBe(true);
  });

  it("v2 opens on your own 'that's my twin', not on a cousin-only yes", () => {
    expect(storyOpen(2, null, false)).toBe(false);
    expect(storyOpen(2, "cousin", false)).toBe(false);
    expect(storyOpen(2, "twin", false)).toBe(true);
    expect(storyOpen(2, "cousin", true)).toBe(true);
  });
});

describe("story sign-ups in the database", () => {
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
    await sql.end();
  });

  it("a v2 card can sign up after its own yes, a v1 card can't until the other side says yes too", async () => {
    const v2 = await makeUser(2);
    const v1 = await makeUser(1);
    const other = await makeUser(2);
    expect(await mayShareStory(v2, other.id)).toBe(false);

    await confirmPair(v2.id, other.id, "direct", { kind: "twin", perfect: false });
    await confirmPair(v1.id, other.id, "direct", { kind: "twin", perfect: false });
    expect(await mayShareStory(v2, other.id)).toBe(true);
    expect(await mayShareStory(v1, other.id)).toBe(false);

    await confirmPair(other.id, v1.id, "direct", { kind: "twin", perfect: false });
    expect(await mayShareStory(v1, other.id)).toBe(true);
  });

  it("going back to v1 drops one-sided sign-ups and keeps the confirmed ones", async () => {
    const me = await makeUser(1);
    const waiting = await makeUser(2);
    const confirmed = await makeUser(2);
    expect(await keepCard(me.id)).toBe(true);

    await confirmPair(me.id, waiting.id, "direct", { kind: "twin", perfect: false });
    await confirmPair(me.id, confirmed.id, "direct", { kind: "twin", perfect: false });
    await confirmPair(confirmed.id, me.id, "direct", { kind: "twin", perfect: false });
    await sql`
      INSERT INTO story_optins (user_id, other_id, email)
      VALUES (${me.id}, ${waiting.id}, 'a@example.com'), (${me.id}, ${confirmed.id}, 'a@example.com')`;

    expect(await goBackTo60Days(me.id)).toBe("v1");
    const left = await sql<{ other_id: string }[]>`SELECT other_id FROM story_optins WHERE user_id = ${me.id}`;
    expect(left.map((r) => r.other_id)).toEqual([confirmed.id]);
  });
});
