import "server-only";
import { randomBytes } from "node:crypto";
import { sql } from "./db";
import { hashToken } from "./data";

/** Long enough for one redirect, even on a slow phone; short enough that a leaked URL is useless. */
export const HANDOFF_TTL_SEC = 120;

/** A one-time code for moving a card to another host (see the handoffs table in schema.sql). */
export async function mintHandoff(userId: string): Promise<string> {
  const code = randomBytes(24).toString("base64url");
  await sql`DELETE FROM handoffs WHERE expires_at < now()`;
  await sql`
    INSERT INTO handoffs (token_hash, user_id, expires_at)
    VALUES (${hashToken(code)}, ${userId}, now() + make_interval(secs => ${HANDOFF_TTL_SEC}))`;
  return code;
}

/**
 * Uses up a hand-off code and gives back a fresh sign-in token for its card (a sessions row, like a
 * match email's), or null if the code is unknown, already used, expired, or its card was deleted.
 * The code is consumed even when it has expired, so it can only ever be tried once.
 */
export async function redeemHandoff(code: string): Promise<string | null> {
  const token = randomBytes(24).toString("base64url");
  const [row] = await sql<{ user_id: string }[]>`
    WITH h AS (DELETE FROM handoffs WHERE token_hash = ${hashToken(code)} RETURNING user_id, expires_at)
    INSERT INTO sessions (token_hash, user_id)
    SELECT ${hashToken(token)}, user_id FROM h WHERE expires_at > now()
    RETURNING user_id`;
  return row ? token : null;
}
