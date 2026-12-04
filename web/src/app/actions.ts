"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { SESSION_COOKIE, SESSION_FLAG_COOKIE, currentUser, isPerfectMatch, refreshCandidates } from "@/lib/data";
import { OLD_ADULT_FLAG, PARTNER_FLAG } from "@/lib/session-flag";
import { increment, isClientEvent } from "@/lib/analytics";
import { CAMPAIGN_COOKIE, campaignFromCookie } from "@/lib/campaigns";
import { confirmPair, dismissPair, undismissPair, type ConfirmKind } from "@/lib/pairs";
import { saveNotifyEmail } from "@/lib/notify";
import { cleanEmail } from "@/lib/validate";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const currentCampaign = async () => campaignFromCookie((await cookies()).get(CAMPAIGN_COOKIE)?.value);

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

export type NotifyState = { error?: "invalid" | "failed" } | null;

/** Turns match emails on from the matches page (an empty or bad address is refused), or off with stop=1. */
export async function setMatchEmails(_prev: NotifyState, form: FormData): Promise<NotifyState> {
  const user = await currentUser();
  if (!user) return { error: "failed" };
  const stop = form.get("stop") === "1";
  const email = stop ? null : cleanEmail(form.get("email"));
  if (!stop && !email) return { error: "invalid" };
  try {
    const [row] = await sql<{ campaign: string }[]>`SELECT campaign FROM users WHERE id = ${user.id}`;
    await saveNotifyEmail(sql, user.id, email, row?.campaign ?? "direct");
  } catch (err) {
    console.error("saving match emails failed", err);
    return { error: "failed" };
  }
  refresh();
  return null;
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
