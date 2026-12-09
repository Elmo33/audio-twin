import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const req = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (req.cookies.has(name) ? { value: req.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void req.cookies.set(name, value),
    delete: (name: string) => void req.cookies.delete(name),
  }),
}));

const { sql } = await import("@/lib/db");
const { SESSION_COOKIE, hashToken } = await import("@/lib/data");
const { saveContact } = await import("@/app/actions");

const ALIAS = "contact-box-test";

async function signedIn(isAdult: boolean) {
  const token = randomBytes(12).toString("base64url");
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias, is_adult) VALUES (${hashToken(token)}, ${ALIAS}, ${isAdult}) RETURNING id`;
  req.cookies.set(SESSION_COOKIE, token);
  return id;
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const row = async (id: string) =>
  (await sql<{ contact: string | null; is_adult: boolean }[]>`SELECT contact, is_adult FROM users WHERE id = ${id}`)[0];

describe("adding a contact from the match pages (saveContact)", () => {
  beforeEach(() => req.cookies.clear());
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
    await sql.end();
  });

  it("saves it, trimmed, for a card that already ticked 18+", async () => {
    const id = await signedIn(true);
    expect(await saveContact(null, form({ contact: "  @twin.me  " }))).toEqual({ saved: true });
    expect(await row(id)).toEqual({ contact: "@twin.me", is_adult: true });
  });

  it("asks for the 18+ tick first, like the form, and records it with the contact", async () => {
    const id = await signedIn(false);
    expect(await saveContact(null, form({ contact: "@me" }))).toEqual({ error: "adult" });
    expect(await row(id)).toEqual({ contact: null, is_adult: false });
    expect(await saveContact(null, form({ contact: "@me", adult: "1" }))).toEqual({ saved: true });
    expect(await row(id)).toEqual({ contact: "@me", is_adult: true });
  });

  it("refuses an empty contact, a card under 18, and nobody signed in", async () => {
    const id = await signedIn(true);
    expect(await saveContact(null, form({ contact: "   " }))).toEqual({ error: "invalid" });
    await sql`INSERT INTO profiles (user_id, kind, age) VALUES (${id}, 'twin', 30), (${id}, 'me', 17)`;
    expect(await saveContact(null, form({ contact: "@me" }))).toEqual({ error: "failed" });
    expect((await row(id)).contact).toBeNull();
    req.cookies.clear();
    expect(await saveContact(null, form({ contact: "@me" }))).toEqual({ error: "failed" });
  });
});
