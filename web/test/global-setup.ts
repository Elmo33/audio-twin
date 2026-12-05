import { fileURLToPath } from "node:url";
import postgres from "postgres";

/** Creates a throwaway `twin_test` database next to the dev one and applies the real schema. */
export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin_test");
  const dbName = url.pathname.slice(1);
  const admin = postgres({ ...parse(url), database: "postgres", max: 1, onnotice: () => {} });
  const [exists] = await admin`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
  if (!exists) await admin.unsafe(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  const db = postgres(url.toString(), { max: 1, onnotice: () => {} });
  await db.file(fileURLToPath(new URL("../db/schema.sql", import.meta.url)));
  // Built by setup.mjs in production (CONCURRENTLY, outside schema.sql's transaction).
  await db`CREATE UNIQUE INDEX IF NOT EXISTS users_submit_key_idx ON users (submit_key_hash)`;
  await db`
    CREATE INDEX IF NOT EXISTS profiles_match_idx ON profiles (kind, city_id)
    INCLUDE (user_id, age, star_sign, listens, joined_month, joined_year, shared_artists, listening_age, play_threshold)`;
  await db`
    CREATE INDEX IF NOT EXISTS profiles_artist_a_idx ON profiles (artist_key(artist_a)) INCLUDE (user_id, artist_a) WHERE kind = 'twin'`;
  await db`
    CREATE INDEX IF NOT EXISTS profiles_artist_b_idx ON profiles (artist_key(artist_b)) INCLUDE (user_id, artist_b) WHERE kind = 'twin'`;
  await db`CREATE INDEX IF NOT EXISTS rate_limits_window_idx ON rate_limits (window_start)`;
  await db`CREATE INDEX IF NOT EXISTS confirmations_to_idx ON confirmations (to_user)`;
  await db`CREATE INDEX IF NOT EXISTS users_v1_created_idx ON users (created_at) WHERE policy = 1`;
  await db`CREATE INDEX IF NOT EXISTS users_v2_seen_idx ON users (coalesce(last_seen_at, created_at)) WHERE policy = 2`;
  await db.end();
}

function parse(url: URL) {
  return {
    host: url.hostname,
    port: Number(url.port || 5432),
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}
