"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { SESSION_COOKIE, SESSION_FLAG_COOKIE, currentUser, findCandidates, isPerfectMatch, refreshCandidates } from "@/lib/data";
import { OLD_ADULT_FLAG, PARTNER_FLAG } from "@/lib/session-flag";
import { increment, isClientEvent } from "@/lib/analytics";
import { confirmPair, dismissPair, undismissPair, type ConfirmKind } from "@/lib/pairs";
import { optInLimited, saveNotifyEmail } from "@/lib/notify";
import { clientNetwork } from "@/lib/submit";
import { cleanEmail } from "@/lib/validate";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The campaign a click is counted under: the card's own, or "direct" for visitors without one. */
async function currentCampaign() {
  const user = await currentUser();
  if (!user) return "direct";
  const [row] = await sql<{ campaign: string }[]>`SELECT campaign FROM users WHERE id = ${user.id}`;
  return row?.campaign ?? "direct";
}

export async function confirmTwin(otherId: string) {
  await confirmMatch(otherId, "twin");
}

/** "Not my twin, but let's be audio cousins": contacts unlock the same way, once both say yes. */
export async function confirmCousin(otherId: string) {
  await confirmMatch(otherId, "cousin");
}

async function confirmMatch(otherId: string, kind: ConfirmKind) {
  const user = await currentUser();
  if (!user || user.id === otherId || !UUID.test(otherId)) return;
  const [row] = await sql<{ campaign: string }[]>`SELECT campaign FROM users WHERE id = ${user.id}`;
  // Only twin pairs can count as perfect, so cousins skip the scoring.
  const perfect = kind === "twin" && (await isPerfectMatch(user, otherId));
  await confirmPair(user.id, otherId, row?.campaign ?? "direct", { kind, perfect });
  refresh();
}

/** "No, that's not my twin": hides them from my matches (they aren't told) and goes back to the list. */
export async function notMyTwin(otherId: string) {
  const user = await currentUser();
  if (!user || user.id === otherId || !UUID.test(otherId)) return;
  if (await dismissPair(user.id, otherId)) {
    const [row] = await sql<{ campaign: string }[]>`SELECT campaign FROM users WHERE id = ${user.id}`;
    await increment(sql, "match_dismissed", row?.campaign ?? "direct");
  }
  // The list is cached: recompute it so they're gone now and someone else can take their place.
  refreshCandidates(user.id);
  redirect("/matches");
}

/** Undo for notMyTwin, from the "Hidden" list on /matches. */
export async function showAgain(otherId: string) {
  const user = await currentUser();
  if (!user || !UUID.test(otherId)) return;
  await undismissPair(user.id, otherId);
  refreshCandidates(user.id);
  refresh();
}

export type NotifyState = { error?: "invalid" | "failed" | "limited" } | null;

/**
 * Turns match emails on from the matches page (an empty or bad address is refused), or off with stop=1.
 * A new or changed address counts toward the network's daily limit (NOTIFY_OPTIN_LIMIT).
 */
export async function setMatchEmails(_prev: NotifyState, form: FormData): Promise<NotifyState> {
  const user = await currentUser();
  if (!user) return { error: "failed" };
  const stop = form.get("stop") === "1";
  const email = stop ? null : cleanEmail(form.get("email"));
  if (!stop && !email) return { error: "invalid" };
  try {
    const [row] = await sql<{ campaign: string }[]>`SELECT campaign FROM users WHERE id = ${user.id}`;
    const campaign = row?.campaign ?? "direct";
    const network = await clientNetwork();
    // One transaction, so a save that fails gives the count back.
    const limited = await sql.begin(async (tx) => {
      if (email && (await optInLimited(tx, user.id, email, network))) return true;
      await saveNotifyEmail(tx, user.id, email, campaign);
      return false;
    });
    if (limited) {
      await increment(sql, "notify_rate_limited", campaign).catch(() => {});
      return { error: "limited" };
    }
  } catch (err) {
    console.error("saving match emails failed", err);
    return { error: "failed" };
  }
  refresh();
  return null;
}

export type StoryState = { error?: "invalid" | "failed"; saved?: string } | null;

/**
 * "We're up for sharing our story", from a confirmed match: keeps an email, given for that purpose
 * only, so the owner can get in touch. 18+ and only once both have confirmed each other.
 */
export async function shareStory(otherId: string, _prev: StoryState, form: FormData): Promise<StoryState> {
  const user = await currentUser();
  if (!user || !user.is_adult || !UUID.test(otherId)) return { error: "failed" };
  const email = cleanEmail(form.get("email"));
  if (!email) return { error: "invalid" };
  try {
    const [a, b] = user.id < otherId ? [user.id, otherId] : [otherId, user.id];
    const [pair] = await sql`SELECT 1 FROM confirmed_pairs WHERE user_a = ${a} AND user_b = ${b}`;
    if (!pair) return { error: "failed" };
    const perfect = (await findCandidates(user)).find((c) => c.id === otherId)?.result.perfect ?? false;
    const [row] = await sql<{ campaign: string; inserted: boolean }[]>`
      WITH up AS (
        INSERT INTO story_optins (user_id, other_id, email, perfect) VALUES (${user.id}, ${otherId}, ${email}, ${perfect})
        ON CONFLICT (user_id, other_id) DO UPDATE SET email = EXCLUDED.email
        RETURNING (xmax = 0) AS inserted)
      SELECT u.campaign, up.inserted FROM up, users u WHERE u.id = ${user.id}`;
    if (row?.inserted) await increment(sql, "story_optin", row.campaign);
  } catch (err) {
    console.error("saving story opt-in failed", err);
    return { error: "failed" };
  }
  return { saved: email };
}

export async function deleteMe() {
  const user = await currentUser();
  if (user) {
    // Other people's cached match lists may still hold this card; findCandidates drops it on read.
    await sql`DELETE FROM users WHERE id = ${user.id}`;
  }
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(SESSION_FLAG_COOKIE);
  store.delete(PARTNER_FLAG);
  store.delete(OLD_ADULT_FLAG);
  redirect("/");
}

export async function trackEvent(event: string) {
  if (!isClientEvent(event)) return;
  await increment(sql, event, await currentCampaign());
}
