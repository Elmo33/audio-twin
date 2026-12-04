import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

const { sql } = await import("@/lib/db");
const { hashToken } = await import("@/lib/data");
const { purgeExpired } = await import("@/lib/retention");

const ALIAS = "retention-test";

async function user(createdDaysAgo: number) {
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias, created_at)
    VALUES (${hashToken(randomBytes(12).toString("base64url"))}, ${ALIAS}, now() - make_interval(days => ${createdDaysAgo}))
    RETURNING id`;
  return id;
}

describe("purgeExpired", () => {
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
    await sql`DELETE FROM reports WHERE message LIKE 'retention-test%'`;
    await sql`DELETE FROM rate_limits WHERE key LIKE 'retention-test:%'`;
    await sql`DELETE FROM notify_addresses WHERE address_hash LIKE 'retention-test:%'`;
    await sql.end();
  });

  it("deletes what's past retention and keeps the rest, without anyone visiting", async () => {
    const [old, fresh] = [await user(61), await user(59)];
    await sql`INSERT INTO notify_emails (user_id, email) VALUES (${old}, 'old@example.com')`;
    await sql`INSERT INTO reports (kind, message, created_at) VALUES ('other', 'retention-test old', now() - interval '61 days')`;
    await sql`INSERT INTO reports (kind, message) VALUES ('other', 'retention-test new')`;
    await sql`INSERT INTO rate_limits (key, window_start, count) VALUES ('retention-test:old', now() - interval '25 hours', 1)`;
    await sql`INSERT INTO rate_limits (key, window_start, count) VALUES ('retention-test:new', now(), 1)`;
    const expired = randomBytes(12).toString("base64url");
    await sql`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (${hashToken(expired)}, ${fresh}, now() - interval '1 minute')`;
    // hashed match-email addresses outlive a deleted card, but not 60 days
    await sql`
      INSERT INTO notify_addresses (address_hash, confirmed_at, created_at)
      VALUES ('retention-test:old', now(), now() - interval '61 days'), ('retention-test:new', now(), now() - interval '59 days')`;

    await purgeExpired();

    expect((await sql`SELECT id FROM users WHERE alias = ${ALIAS}`).map((r) => r.id)).toEqual([fresh]);
    expect(await sql`SELECT 1 FROM notify_emails WHERE user_id = ${old}`).toHaveLength(0);
    expect((await sql`SELECT message FROM reports WHERE message LIKE 'retention-test%'`).map((r) => r.message)).toEqual([
      "retention-test new",
    ]);
    expect((await sql`SELECT key FROM rate_limits WHERE key LIKE 'retention-test:%'`).map((r) => r.key)).toEqual([
      "retention-test:new",
    ]);
    expect(await sql`SELECT 1 FROM sessions WHERE token_hash = ${hashToken(expired)}`).toHaveLength(0);
    expect(
      (await sql`SELECT address_hash FROM notify_addresses WHERE address_hash LIKE 'retention-test:%'`).map((r) => r.address_hash),
    ).toEqual(["retention-test:new"]);
  });
});
