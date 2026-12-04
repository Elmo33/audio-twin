import "server-only";
import { sql } from "@/lib/db";
import { hashToken, rateLimited } from "@/lib/data";
import { ipBucket } from "@/lib/ip";
import { cleanEmail, cleanString } from "@/lib/validate";

// Reports per network per hour: plenty for a real problem, too few to fill the table.
export const FEEDBACK_LIMIT = 5;
const FEEDBACK_WINDOW_SEC = 3_600;
export const FEEDBACK_RETENTION_DAYS = 60;
export const MESSAGE_MAX = 2_000;

export const FEEDBACK_KINDS = ["bug", "matching", "privacy", "other"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export type FeedbackError = "invalid" | "bad_email" | "rate_limited";

/**
 * Saves a "Report a problem" message. `userId` is the sender's card, passed only when they chose to
 * include it. Returns an error, or null once it's saved.
 */
export async function saveFeedback(input: unknown, ip: string, userId: string | null): Promise<FeedbackError | null> {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const kind = FEEDBACK_KINDS.find((k) => k === r.kind);
  const message = cleanString(r.message, MESSAGE_MAX);
  if (!kind || !message || message.length < 5) return "invalid";

  const rawEmail = cleanString(r.replyTo, 254);
  const replyTo = rawEmail ? cleanEmail(rawEmail) : null;
  if (rawEmail && !replyTo) return "bad_email";

  // Only a path on this site: never a full URL that could carry someone's private link.
  const rawPage = cleanString(r.page, 200);
  const page = rawPage?.startsWith("/") && !/^\/(r|u)\//.test(rawPage) ? rawPage.split(/[?#]/)[0] : null;
  const ref = cleanString(r.ref, 64);
  const userAgent = cleanString(r.userAgent, 300);

  if (await rateLimited(sql, `feedback:${hashToken(ipBucket(ip))}`, FEEDBACK_LIMIT, FEEDBACK_WINDOW_SEC))
    return "rate_limited";

  await sql`DELETE FROM reports WHERE created_at < now() - make_interval(days => ${FEEDBACK_RETENTION_DAYS})`;
  await sql`
    INSERT INTO reports (kind, message, reply_to, page, ref, user_agent, user_id)
    VALUES (${kind}, ${message}, ${replyTo}, ${page}, ${ref}, ${userAgent}, ${userId})`;
  return null;
}
