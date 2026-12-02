import postgres from "postgres";

const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

// Exported so tests can run these exact settings against real stalls, with shorter timeouts.
export const DB_OPTIONS = {
  max: 5,
  // Neon's pooled endpoint runs PgBouncer in transaction mode
  prepare: false,
  onnotice: () => {},
  // Fail fast when the DB is down or overloaded instead of hanging until the function timeout.
  // All in seconds. The driver's defaults are 30s to connect and no limit on queueing or queries.
  connect_timeout: 10,
  // A query waiting for one of the `max` connections gives up instead of queueing forever.
  queue_timeout: 10,
  // Waiting plus running. Client-side, so it also covers a pooler that stops answering,
  // which a server-side statement_timeout can't.
  query_timeout: 20,
  // Don't hold idle connections on warm or frozen serverless instances.
  idle_timeout: 20,
} satisfies postgres.Options<Record<string, never>>;

export const sql =
  globalForDb.sql ?? postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", DB_OPTIONS);

if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;
