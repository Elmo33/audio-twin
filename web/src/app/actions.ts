"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { SESSION_COOKIE, SESSION_FLAG_COOKIE, currentUser, isPerfectMatch } from "@/lib/data";
import { increment, isClientEvent } from "@/lib/analytics";
import { CAMPAIGN_COOKIE, campaignFromCookie } from "@/lib/campaigns";
import { confirmPair } from "@/lib/pairs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const currentCampaign = async () => campaignFromCookie((await cookies()).get(CAMPAIGN_COOKIE)?.value);

export async function confirmTwin(otherId: string) {
  const user = await currentUser();
  if (!user || user.id === otherId || !UUID.test(otherId)) return;
  const [row] = await sql<{ campaign: string }[]>`SELECT campaign FROM users WHERE id = ${user.id}`;
  const perfect = await isPerfectMatch(user, otherId);
  await confirmPair(user.id, otherId, row?.campaign ?? "direct", { perfect });
  refresh();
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
  redirect("/");
}

export async function trackEvent(event: string) {
  if (!isClientEvent(event)) return;
  await increment(sql, event, await currentCampaign());
}
