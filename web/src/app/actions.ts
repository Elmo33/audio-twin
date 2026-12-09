"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import {
  SESSION_COOKIE, SESSION_FLAG_COOKIE, currentUser, findCandidates, getConfirmations, getProfiles, getUserById,
  hiddenForAge, isPerfectMatch,
} from "@/lib/data";
import { buildCheck, grade, passed, saveCheck } from "@/lib/music-check";
import { OLD_ADULT_FLAG, PARTNER_FLAG } from "@/lib/session-flag";
import { increment, isClientEvent } from "@/lib/analytics";
import { confirmPair, dismissPair, undismissPair, undoYes, type ConfirmKind } from "@/lib/pairs";
import { optInLimited, saveNotifyEmail } from "@/lib/notify";
import { clientNetwork } from "@/lib/submit";
import { cleanEmail, cleanString } from "@/lib/validate";
import { goBackTo60Days, keepCard, mayShareStory, setNews, type Policy } from "@/lib/policy";
import { cardCookieMaxAge } from "@/lib/session-flag";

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

export type MusicCheckState = { error?: "pick" | "closed" } | null;

/**
 * The music check (lib/music-check.ts): one try at picking, blind, the two artists and the gifted song
 * on the other person's card. Only after saying "that's my twin", and only when both cards are v2.
 */
export async function submitMusicCheck(otherId: string, _prev: MusicCheckState, form: FormData): Promise<MusicCheckState> {
  const user = await currentUser();
  if (!user || user.id === otherId || !UUID.test(otherId)) return { error: "closed" };
  const [other, theirs, { mine }] = await Promise.all([getUserById(otherId), getProfiles(otherId), getConfirmations(user.id, otherId)]);
  if (user.policy !== 2 || other?.policy !== 2 || !theirs || mine !== "twin") return { error: "closed" };
  const check = await buildCheck(otherId, user.id, theirs.twin);
  if (!check) return { error: "closed" };
  const song = form.get("song");
  const result = grade(theirs.twin, check, form.getAll("artist").map(String), typeof song === "string" ? song : null);
  if (!result) return { error: "pick" };
  if (await saveCheck(user.id, otherId, result)) {
    await increment(sql, passed(result) ? "music_check_passed" : "music_check_failed", await currentCampaign());
  }
  refresh();
  return null;
}

/** "No, that's not my twin": hides them from my matches (they aren't told) and goes back to the list. */
export async function notMyTwin(otherId: string) {
  const user = await currentUser();
  if (!user || user.id === otherId || !UUID.test(otherId)) return;
  if (await dismissPair(user.id, otherId)) {
    const [row] = await sql<{ campaign: string }[]>`SELECT campaign FROM users WHERE id = ${user.id}`;
    await increment(sql, "match_dismissed", row?.campaign ?? "direct");
  }
  redirect("/matches");
}

/**
 * "Undo my yes" on a match, and "this was a mistake" once both had confirmed (lib/pairs.ts undoYes).
 * A one-sided undo stays on the match, which offers the choice again; an ended pair is hidden, so
 * that one goes back to the list.
 */
export async function takeBackYes(otherId: string) {
  const user = await currentUser();
  if (!user || user.id === otherId || !UUID.test(otherId)) return;
  const undone = await undoYes(user.id, otherId);
  if (undone !== "none") {
    const [row] = await sql<{ campaign: string }[]>`SELECT campaign FROM users WHERE id = ${user.id}`;
    await increment(sql, undone === "pair" ? "pair_undone" : "yes_undone", row?.campaign ?? "direct");
  }
  if (undone === "pair") redirect("/matches");
  refresh();
}

/** Undo for notMyTwin, from the "Hidden" list on /matches. */
export async function showAgain(otherId: string) {
  const user = await currentUser();
  if (!user || !UUID.test(otherId)) return;
  await undismissPair(user.id, otherId);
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
  // Only the news emails (v2 cards), from the box once match emails are on.
  if (form.get("newsOnly") === "1") {
    try {
      await setNews(sql, user.id, user.policy === 2 && form.get("news") === "1");
    } catch (err) {
      console.error("saving news emails failed", err);
      return { error: "failed" };
    }
    refresh();
    return null;
  }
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
      // News emails (v2 cards only) ride on the same address; saveNotifyEmail stops them with it.
      if (email && user.policy === 2) await setNews(tx, user.id, form.get("news") === "1");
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

export type ContactState = { error?: "invalid" | "adult" | "failed"; saved?: boolean } | null;

/**
 * Adds or changes the contact a confirmed match sees, from the match pages: most people skip it on
 * the form and only miss it once someone has said yes. Same field and rules as the form (lib/submit.ts):
 * 18+ only, shown to nobody until both have confirmed.
 */
export async function saveContact(_prev: ContactState, form: FormData): Promise<ContactState> {
  const user = await currentUser();
  if (!user) return { error: "failed" };
  const contact = cleanString(form.get("contact"), 120);
  if (!contact) return { error: "invalid" };
  if (!user.is_adult && form.get("adult") !== "1") return { error: "adult" };
  try {
    // A card under 18 is out of matching and of contact exchange, whatever box is ticked.
    const own = await getProfiles(user.id);
    if (own && hiddenForAge(own)) return { error: "failed" };
    await sql`UPDATE users SET contact = ${contact}, is_adult = true WHERE id = ${user.id}`;
  } catch (err) {
    console.error("saving contact failed", err);
    return { error: "failed" };
  }
  refresh();
  return { saved: true };
}

export type StoryState = { error?: "invalid" | "failed"; saved?: string } | null;

/**
 * "We're up for sharing our story": keeps an email, given for that purpose only, so the owner can get
 * in touch. 18+, and only where storyOpen allows: once both have confirmed, or on a v2 card as soon as
 * you've said "that's my twin" yourself.
 */
export async function shareStory(otherId: string, _prev: StoryState, form: FormData): Promise<StoryState> {
  const user = await currentUser();
  if (!user || !user.is_adult || !UUID.test(otherId)) return { error: "failed" };
  const email = cleanEmail(form.get("email"));
  if (!email) return { error: "invalid" };
  try {
    if (!(await mayShareStory(user, otherId))) return { error: "failed" };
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

/** Re-sets the sign-in cookies for how long the card's policy allows (lib/policy.ts). */
async function resetSessionAge(token: string, policy: Policy) {
  const store = await cookies();
  const secure = process.env.NODE_ENV === "production";
  const maxAge = cardCookieMaxAge(policy);
  store.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure, maxAge, path: "/" });
  store.set(SESSION_FLAG_COOKIE, "1", { sameSite: "lax", secure, maxAge, path: "/" });
}

export type KeepState = { kept?: boolean; error?: "failed" } | null;

/** "Keep looking for my twin": moves a card made under the 60-day policy to the current one. */
export async function keepMyCard(): Promise<KeepState> {
  const user = await currentUser();
  if (!user) return { error: "failed" };
  try {
    if (user.policy === 1) await keepCard(user.id);
  } catch (err) {
    console.error("keeping card failed", err);
    return { error: "failed" };
  }
  await resetSessionAge(user.token, 2);
  refresh();
  return { kept: true };
}

/**
 * "Go back to 60 days" (and the Undo right after keeping): takes back keepMyCard. A card already
 * older than 60 days is deleted, as the 60-day policy promises, and the browser signed out.
 */
export async function goBackTo60() {
  const user = await currentUser();
  if (!user) return;
  const result = await goBackTo60Days(user.id);
  if (result === "deleted") {
    const store = await cookies();
    store.delete(SESSION_COOKIE);
    store.delete(SESSION_FLAG_COOKIE);
    store.delete(PARTNER_FLAG);
    store.delete(OLD_ADULT_FLAG);
    redirect("/");
  }
  if (result === "v1") await resetSessionAge(user.token, 1);
  refresh();
}

export async function deleteMe() {
  const user = await currentUser();
  if (user) {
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
