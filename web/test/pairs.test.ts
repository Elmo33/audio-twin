import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { confirmPair } from "@/lib/pairs";

const CAMPAIGN = "pair-test";

async function makeUser() {
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias) VALUES (${randomUUID()}, 'test') RETURNING id`;
  return id;
}

const pairCount = async () =>
  (await sql<{ n: number }[]>`
    SELECT coalesce(sum(count), 0)::int AS n FROM analytics_daily
    WHERE event = 'pair_confirmed' AND campaign = ${CAMPAIGN}`)[0].n;

describe("mutual confirmation is counted exactly once", () => {
  beforeEach(async () => {
    await sql`DELETE FROM analytics_daily WHERE campaign = ${CAMPAIGN}`;
  });
  afterAll(async () => {
    await sql`DELETE FROM analytics_daily WHERE campaign = ${CAMPAIGN}`;
    await sql`DELETE FROM users WHERE alias = 'test'`;
    await sql.end();
  });

  it("counts on the second confirmation, not the first, and ignores retries", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    expect(await confirmPair(a, b, CAMPAIGN)).toEqual({ mutual: false, counted: false });
    expect(await pairCount()).toBe(0);

    expect(await confirmPair(b, a, CAMPAIGN)).toEqual({ mutual: true, counted: true });
    await confirmPair(b, a, CAMPAIGN);
    await confirmPair(a, b, CAMPAIGN);
    expect(await pairCount()).toBe(1);
  });

  it("counts the pair when both confirmations are in flight at once", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    let firstChecked!: () => void;
    const checked = new Promise<void>((r) => (firstChecked = r));
    let releaseFirst!: () => void;
    const hold = new Promise<void>((r) => (releaseFirst = r));

    // A has inserted and checked for B's row but not committed yet when B confirms.
    const first = confirmPair(a, b, CAMPAIGN, {
      beforeCommit: async () => {
        firstChecked();
        await hold;
      },
    });
    await checked;
    const second = confirmPair(b, a, CAMPAIGN);
    await new Promise((r) => setTimeout(r, 150));
    releaseFirst();

    const results = await Promise.all([first, second]);
    expect(results.filter((r) => r.counted)).toHaveLength(1);
    expect(await pairCount()).toBe(1);
  });

  it("counts once per pair under concurrent confirmations and retries", async () => {
    const pairs = await Promise.all(Array.from({ length: 15 }, async () => [await makeUser(), await makeUser()] as const));
    await Promise.all(
      pairs.flatMap(([a, b]) => [
        confirmPair(a, b, CAMPAIGN),
        confirmPair(b, a, CAMPAIGN),
        confirmPair(a, b, CAMPAIGN),
        confirmPair(b, a, CAMPAIGN),
      ]),
    );
    expect(await pairCount()).toBe(pairs.length);

    const [{ n }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM confirmed_pairs
      WHERE user_a IN ${sql(pairs.flat())} OR user_b IN ${sql(pairs.flat())}`;
    expect(n).toBe(pairs.length);
  });
});
