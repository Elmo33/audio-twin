import type postgres from "postgres";

/**
 * Aggregate funnel counters. Only (day, event, campaign, count) is stored.
 * share_* events mean the user used that control, not that anything was published.
 * landing_visit and form_start are no longer counted: each cost a function call and a write to one
 * shared row on every visit. They stay listed so older rows still read.
 */
export const EVENTS = [
  "landing_visit",
  "form_start",
  "card_submitted",
  "submit_rate_limited",
  "edit_rate_limited",
  "share_native",
  "share_copy",
  "share_download",
  "pair_confirmed",
  // a confirmed twin pair that is a perfect match (see isPerfect in src/lib/match.ts)
  "perfect_pair_confirmed",
  // the same, for pairs confirmed before it was tracked; written only by db/backfill-perfect.mjs
  "perfect_pair_backfilled",
  // both confirmed and at least one said "audio cousins" instead of "twin"; never counted as pair_confirmed
  "cousin_pair_confirmed",
  // "No, that's not my twin": someone hid a match (undoing it doesn't subtract)
  "match_dismissed",
  // a yes taken back before the other person answered, and a confirmed pair ended as a mistake
  // (undoYes in src/lib/pairs.ts); neither subtracts from the confirmed counts above
  "yes_undone",
  "pair_undone",
  // a click on the Equals partner box (removed Dec 2026 when the cross-promotion ended); kept so older rows still read
  "partner_equals_click",
  // a click on the "share your story" banner shown after both confirmed (src/components/ShareStory.tsx)
  "story_instagram_click",
  "story_x_click",
  // match emails (src/lib/notify.ts): turned on, turned off, sent, and sends that failed
  "notify_optin",
  "notify_stopped",
  "notify_email_sent",
  "notify_email_failed",
  // a card's match emails not turned on because its network reached the daily limit (NOTIFY_OPTIN_LIMIT)
  "notify_rate_limited",
  // "we're up for sharing our story" on a confirmed match (src/components/ShareStory.tsx)
  "story_optin",
  // the music check (src/lib/music-check.ts): someone picked a card's artists and song blind, and got them right or not
  "music_check_passed",
  "music_check_failed",
  // the way from the home page to Lezgo, the maker's next project (Dec 2026): "Help me test Lezgo" on the home
  // page, the end of /lezgo coming into view (once per page view), and its iPhone and Android buttons
  "lezgo_help_click",
  "lezgo_read",
  "lezgo_iphone_click",
  "lezgo_android_click",
  // the single "Open Lezgo" button, live for a few hours on 25 Dec 2026; kept so older rows still read
  "lezgo_click",
] as const;
export type AnalyticsEvent = (typeof EVENTS)[number];

/** Events the browser may report. Submissions and confirmations are counted server-side only. */
export const CLIENT_EVENTS = ["share_native", "share_copy", "share_download", "story_instagram_click", "story_x_click", "lezgo_help_click", "lezgo_read", "lezgo_iphone_click", "lezgo_android_click"] as const;
export type ClientEvent = (typeof CLIENT_EVENTS)[number];

export const isClientEvent = (v: unknown): v is ClientEvent => (CLIENT_EVENTS as readonly unknown[]).includes(v);

export async function increment(db: postgres.Sql | postgres.TransactionSql, event: AnalyticsEvent, campaign: string) {
  await db`
    INSERT INTO analytics_daily (day, event, campaign, count)
    VALUES (current_date, ${event}, ${campaign}, 1)
    ON CONFLICT (day, event, campaign) DO UPDATE SET count = analytics_daily.count + 1`;
}
