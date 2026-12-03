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

    expect(await confirmPair(b, a, CAMPAIGN)).toEqual({ mutual: true, counted: true, kind: "twin" });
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

  it("counts a perfect pair once, and only when the pair is flagged perfect", async () => {
    const perfectCount = async () =>
      (await sql<{ n: number }[]>`
        SELECT coalesce(sum(count), 0)::int AS n FROM analytics_daily
        WHERE event = 'perfect_pair_confirmed' AND campaign = ${CAMPAIGN}`)[0].n;

    const [a, b, c, d] = [await makeUser(), await makeUser(), await makeUser(), await makeUser()];

    // not perfect: counted as a pair, not as a perfect one
    await confirmPair(a, b, CAMPAIGN, { perfect: false });
    await confirmPair(b, a, CAMPAIGN, { perfect: false });
    expect(await pairCount()).toBe(1);
    expect(await perfectCount()).toBe(0);

    // perfect: the first confirmation counts nothing, the second counts the pair once, retries add nothing
    await confirmPair(c, d, CAMPAIGN, { perfect: true });
    expect(await perfectCount()).toBe(0);
    await confirmPair(d, c, CAMPAIGN, { perfect: true });
    await confirmPair(d, c, CAMPAIGN, { perfect: true });
    await confirmPair(c, d, CAMPAIGN, { perfect: true });
    expect(await pairCount()).toBe(2);
    expect(await perfectCount()).toBe(1);
  });

  it("makes audio cousins when either side says cousin, counted apart from twins and never as perfect", async () => {
    const eventCount = async (event: string) =>
      (await sql<{ n: number }[]>`
        SELECT coalesce(sum(count), 0)::int AS n FROM analytics_daily
        WHERE event = ${event} AND campaign = ${CAMPAIGN}`)[0].n;
    const kindOf = async (x: string, y: string) =>
      (await sql<{ kind: string }[]>`
        SELECT kind FROM confirmed_pairs WHERE user_a = ${x < y ? x : y} AND user_b = ${x < y ? y : x}`)[0]?.kind;

    const [a, b, c, d, e, f] = [
      await makeUser(), await makeUser(), await makeUser(), await makeUser(), await makeUser(), await makeUser(),
    ];

    // twin + cousin: cousins, even if the twin side thought it was perfect
    await confirmPair(a, b, CAMPAIGN, { kind: "twin", perfect: true });
    expect(await confirmPair(b, a, CAMPAIGN, { kind: "cousin" })).toEqual({ mutual: true, counted: true, kind: "cousin" });
    expect(await kindOf(a, b)).toBe("cousin");

    // cousin + cousin: cousins
    await confirmPair(c, d, CAMPAIGN, { kind: "cousin" });
    await confirmPair(d, c, CAMPAIGN, { kind: "cousin" });
    expect(await kindOf(c, d)).toBe("cousin");

    // twin + twin: still twins
    await confirmPair(e, f, CAMPAIGN);
    await confirmPair(f, e, CAMPAIGN, { kind: "twin" });
    expect(await kindOf(e, f)).toBe("twin");

    expect(await eventCount("cousin_pair_confirmed")).toBe(2);
    expect(await pairCount()).toBe(1);
    expect(await eventCount("perfect_pair_confirmed")).toBe(0);
  });

  it("keeps the first answer when a confirmation is retried with the other kind", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    await confirmPair(a, b, CAMPAIGN, { kind: "cousin" });
    await confirmPair(a, b, CAMPAIGN, { kind: "twin" });
    const [{ kind }] = await sql<{ kind: string }[]>`
      SELECT kind FROM confirmations WHERE from_user = ${a} AND to_user = ${b}`;
    expect(kind).toBe("cousin");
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
