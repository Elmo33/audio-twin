// Retries after an outage are always started by a person, never automatically: during an overload,
// automatic retries multiply the load. These helpers space out those manual retries.

/** What 503 responses send as Retry-After, in seconds. */
export const RETRY_AFTER_SECONDS = 10;

/** Seconds from a Retry-After header (the delta-seconds form), or `fallback` if absent or unusable. */
export function retryAfterSeconds(header: string | null | undefined, fallback = RETRY_AFTER_SECONDS) {
  const n = Number(header);
  return header && Number.isFinite(n) && n > 0 ? Math.min(n, 120) : fallback;
}

// postgres.js and Node connection/timeout codes, plus SQLSTATEs for connection exceptions (08xxx),
// insufficient resources (53xxx), shutdowns (57P01-57P03) and a canceled (timed-out) statement.
const OUTAGE_CODES = new Set([
  "CONNECT_TIMEOUT", "QUERY_TIMEOUT", "QUEUE_TIMEOUT", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED",
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN",
  "57P01", "57P02", "57P03", "57014",
  "SAVE_TIMEOUT", // our own save deadline (submit.ts)
]);

/** Whether a server error means the DB is unreachable or overloaded, so retrying later can work. */
export function isOutage(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && (OUTAGE_CODES.has(code) || /^(08|53)/.test(code));
}

/** Stretches a wait by 0–50% so clients that failed together don't all retry together. */
export const jitter = (seconds: number, rand = Math.random()) => Math.ceil(seconds * (1 + rand * 0.5));
