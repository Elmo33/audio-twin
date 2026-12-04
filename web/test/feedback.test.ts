import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { sql } = await import("@/lib/db");
const { FEEDBACK_LIMIT, saveFeedback } = await import("@/lib/feedback");

const rows = () => sql`SELECT kind, message, reply_to, page, ref, user_id FROM reports ORDER BY id`;
const clear = async () => {
  await sql`DELETE FROM reports`;
  await sql`DELETE FROM rate_limits WHERE key LIKE 'feedback:%'`;
};

describe("problem reports", () => {
  beforeAll(clear);
  afterAll(clear);

  it("saves a report with the optional details", async () => {
    expect(
      await saveFeedback(
        { kind: "bug", message: "  The form froze  ", replyTo: "a@b.co", page: "/find?x=1", ref: "abc123" },
        "1.1.1.1",
        null,
      ),
    ).toBeNull();
    expect(await rows()).toEqual([
      { kind: "bug", message: "The form froze", reply_to: "a@b.co", page: "/find", ref: "abc123", user_id: null },
    ]);
  });

  it("never keeps a private link or another site as the page", async () => {
    await sql`DELETE FROM reports`;
    expect(await saveFeedback({ kind: "other", message: "hello there", page: "/r/secret-token" }, "1.1.1.2", null)).toBeNull();
    expect(await saveFeedback({ kind: "other", message: "hello there", page: "https://evil.example/x" }, "1.1.1.2", null)).toBeNull();
    expect((await rows()).map((r) => r.page)).toEqual([null, null]);
  });

  it("links the card only when given, and unlinks it when the card is deleted", async () => {
    await sql`DELETE FROM reports`;
    const [u] = await sql<{ id: string }[]>`
      INSERT INTO users (token_hash, alias) VALUES (${"feedback-test-" + Date.now()}, 'tester') RETURNING id`;
    expect(await saveFeedback({ kind: "matching", message: "my twin is missing" }, "1.1.1.3", u.id)).toBeNull();
    expect((await rows())[0].user_id).toBe(u.id);
    await sql`DELETE FROM users WHERE id = ${u.id}`;
    const after = await rows();
    expect(after).toHaveLength(1);
    expect(after[0].user_id).toBeNull();
  });

  it("rejects unknown kinds, empty messages and bad emails", async () => {
    expect(await saveFeedback({ kind: "spam", message: "hello there" }, "1.1.1.4", null)).toBe("invalid");
    expect(await saveFeedback({ kind: "bug", message: " hi " }, "1.1.1.4", null)).toBe("invalid");
    expect(await saveFeedback(null, "1.1.1.4", null)).toBe("invalid");
    expect(await saveFeedback({ kind: "bug", message: "hello there", replyTo: "not-an-email" }, "1.1.1.4", null)).toBe(
      "bad_email",
    );
  });

  it("limits reports per network", async () => {
    for (let i = 0; i < FEEDBACK_LIMIT; i++)
      expect(await saveFeedback({ kind: "bug", message: `report ${i}` }, "2.2.2.2", null)).toBeNull();
    expect(await saveFeedback({ kind: "bug", message: "one more" }, "2.2.2.2", null)).toBe("rate_limited");
    expect(await saveFeedback({ kind: "bug", message: "elsewhere" }, "3.3.3.3", null)).toBeNull();
  });

  it("drops reports older than 60 days", async () => {
    await sql`DELETE FROM reports`;
    await sql`INSERT INTO reports (kind, message, created_at) VALUES ('bug', 'old one', now() - interval '61 days')`;
    expect(await saveFeedback({ kind: "bug", message: "new one" }, "4.4.4.4", null)).toBeNull();
    expect((await rows()).map((r) => r.message)).toEqual(["new one"]);
  });
});
