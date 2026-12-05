import "server-only";
import { sql } from "./db";
import { scorePair } from "./data";
import { matchDots } from "./match";
import { PUBLIC_ORIGIN } from "./site";
import type { Sender } from "./notify";

/**
 * Alerts the site owner (ADMIN_ALERT_EMAIL) about strong real-world pairs worth following up on, as
 * soon as the hourly cron sees them. A pair qualifies when:
 *  - both cards are on privacy policy v2 (read through the v2.* views, so v1 cards never show up),
 *  - at least one of them said yes (twin or cousin) to the other,
 *  - the match has at least MIN_OK agreeing dots and at least MIN_SHARE of the compared dots agree
 *    (7 of 9 compared, or better),
 *  - and they confirmed each other, or at least one of them left contact details.
 * The email says whether contact details exist but never includes them: the policy only lets them be
 * shown to the other person after both confirm. Story sign-up emails are included, since those were
 * given to us to get in touch about featuring the story. Each pair is alerted once (admin_alerts).
 */
export const MIN_OK = 7;
export const MIN_SHARE = 7 / 9;
/** Pairs scored per run: each is one fresh scorePair query. */
const RUN_LIMIT = 200;

type Row = {
  a: string;
  b: string;
  a_alias: string;
  b_alias: string;
  a_said: "twin" | "cousin" | null;
  b_said: "twin" | "cousin" | null;
  a_contact: boolean;
  b_contact: boolean;
  story: string[] | null;
};

export type HotPair = Row & { ok: number; bad: number; strong: boolean; perfect: boolean };

/** Confirmed (one way or both) v2 pairs not alerted yet, each pair once with a < b. */
async function unalerted(): Promise<Row[]> {
  return sql<Row[]>`
    WITH pairs AS (
      SELECT DISTINCT least(from_user, to_user) a, greatest(from_user, to_user) b FROM v2.confirmations
    )
    SELECT p.a, p.b, ua.alias a_alias, ub.alias b_alias,
      (SELECT kind FROM v2.confirmations WHERE from_user = p.a AND to_user = p.b) a_said,
      (SELECT kind FROM v2.confirmations WHERE from_user = p.b AND to_user = p.a) b_said,
      (SELECT contact IS NOT NULL FROM users WHERE id = p.a) a_contact,
      (SELECT contact IS NOT NULL FROM users WHERE id = p.b) b_contact,
      (SELECT array_agg(DISTINCT s.email) FROM story_optins s
        WHERE (s.user_id = p.a AND s.other_id = p.b) OR (s.user_id = p.b AND s.other_id = p.a)) story
    FROM pairs p
    JOIN v2.users ua ON ua.id = p.a
    JOIN v2.users ub ON ub.id = p.b
    WHERE NOT EXISTS (SELECT 1 FROM admin_alerts x WHERE x.user_a = p.a AND x.user_b = p.b)
    LIMIT ${RUN_LIMIT}`;
}

export async function findHotPairs(): Promise<HotPair[]> {
  const out: HotPair[] = [];
  for (const row of await unalerted()) {
    const mutual = row.a_said !== null && row.b_said !== null;
    if (!mutual && !row.a_contact && !row.b_contact) continue;
    const r = await scorePair(row.a, row.b).catch((err) => (console.error("admin alert score failed", err), null));
    if (!r) continue;
    const d = matchDots(r);
    if (d.ok >= MIN_OK && d.ok / (d.ok + d.bad) >= MIN_SHARE) out.push({ ...row, ok: d.ok, bad: d.bad, strong: r.strong, perfect: r.perfect });
  }
  return out;
}

const said = (k: Row["a_said"]) => (k ? `said ${k}` : "hasn't answered");
const yes = (b: boolean) => (b ? "yes" : "no");

function line(p: HotPair) {
  const tags = [p.perfect ? "perfect twin" : p.strong ? "twin match" : "possible twin", p.a_said && p.b_said ? "mutual" : "one-way"];
  return [
    `${p.a_alias} ↔ ${p.b_alias}: ${p.ok} agree, ${p.bad} off (${tags.join(", ")})`,
    `  ${p.a_alias} ${said(p.a_said)}, contact left: ${yes(p.a_contact)}`,
    `  ${p.b_alias} ${said(p.b_said)}, contact left: ${yes(p.b_contact)}`,
    p.story?.length ? `  story sign-up: ${p.story.join(", ")}` : `  no story sign-up`,
  ].join("\n");
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Finds new qualifying pairs, emails them in one message, and marks them as alerted. */
export async function runAdminAlert(send: Sender) {
  const to = process.env.ADMIN_ALERT_EMAIL;
  if (!to) return { skipped: "ADMIN_ALERT_EMAIL not set" };
  const hot = await findHotPairs();
  if (!hot.length) return { sent: 0 };
  const text = [
    `${hot.length} new strong pair${hot.length === 1 ? "" : "s"} on Audio Twin (v2 cards, at least one yes, ${MIN_OK}+ agreeing and 7/9 or better):`,
    "",
    ...hot.map(line),
    "",
    "Contact details aren't included: the privacy policy only shows them to the other person after both confirm. Story sign-up emails may be used to ask about their story.",
  ].join("\n");
  await send({
    to,
    subject: `Audio Twin: ${hot.length} strong pair${hot.length === 1 ? "" : "s"} to follow up`,
    text,
    html: `<pre style="font-family:ui-monospace,monospace;font-size:13px;white-space:pre-wrap">${esc(text)}</pre>`,
    unsubscribeUrl: PUBLIC_ORIGIN,
  });
  // Only after the send, so a failed send is retried next run.
  for (const p of hot) await sql`INSERT INTO admin_alerts (user_a, user_b) VALUES (${p.a}, ${p.b}) ON CONFLICT DO NOTHING`;
  return { sent: hot.length };
}
