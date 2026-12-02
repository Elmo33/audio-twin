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
