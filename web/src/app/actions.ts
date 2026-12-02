"use server";

import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { SESSION_COOKIE, currentUser, hashToken, rateLimited } from "@/lib/data";
import { increment, isClientEvent } from "@/lib/analytics";
import { CAMPAIGN_COOKIE, campaignFromCookie, normalizeCampaign } from "@/lib/campaigns";
import { confirmPair } from "@/lib/pairs";
import { cleanProfile, cleanString, validateProfiles, type SubmitError } from "@/lib/validate";
import type { Submission } from "@/lib/types";

const RETENTION_DAYS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ADJ = ["Velvet", "Neon", "Lo-fi", "Midnight", "Electric", "Cosmic", "Vinyl", "Golden", "Static", "Echo"];
const NOUN = ["Otter", "Fox", "Moth", "Heron", "Lynx", "Comet", "Panda", "Raven", "Koi", "Owl"];
const randomAlias = () =>
  `${ADJ[randomBytes(1)[0] % ADJ.length]} ${NOUN[randomBytes(1)[0] % NOUN.length]}`;

const currentCampaign = async () => campaignFromCookie((await cookies()).get(CAMPAIGN_COOKIE)?.value);

export async function submitProfiles(input: Submission): Promise<SubmitError | void> {
  const twin = cleanProfile(input?.twin);
  const me = cleanProfile(input?.me);
  const invalid = validateProfiles(twin, me);
  if (invalid) return invalid;

  const isAdult = input?.isAdult === true && (me.age == null || me.age >= 18);
  const alias = cleanString(input?.alias, 32) ?? randomAlias();
  const contact = isAdult ? cleanString(input?.contact, 120) : null;

  const existing = await currentUser();
  if (!existing) {
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
    if (await rateLimited(`submit:${hashToken(ip)}`, 5, 3600)) return { error: "rate_limited" };
  }
  const token = existing?.token ?? randomBytes(24).toString("base64url");
  const campaign = await currentCampaign();

  await sql`DELETE FROM users WHERE created_at < now() - make_interval(days => ${RETENTION_DAYS})`;
  await sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`;

  await sql.begin(async (tx) => {
    const [{ id, inserted }] = await tx<{ id: string; inserted: boolean }[]>`
      INSERT INTO users (token_hash, alias, contact, is_adult, campaign)
      VALUES (${hashToken(token)}, ${alias}, ${contact}, ${isAdult}, ${campaign})
      ON CONFLICT (token_hash) DO UPDATE
        SET alias = EXCLUDED.alias, contact = EXCLUDED.contact, is_adult = EXCLUDED.is_adult
      RETURNING id, (xmax = 0) AS inserted`;

    for (const [kind, p] of [["twin", twin], ["me", me]] as const) {
      const { city, ...rest } = p;
      const row = { user_id: id, kind, city_id: city?.id ?? null, ...rest };
      await tx`
        INSERT INTO profiles ${tx(row)}
        ON CONFLICT (user_id, kind) DO UPDATE SET ${tx(row, Object.keys(rest).concat("city_id") as (keyof typeof row)[])}`;
    }

    // Inside the transaction: only counted if the card is actually persisted. Edits aren't new cards.
    if (inserted) await increment(tx, "card_submitted", campaign);
  });

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  redirect("/matches");
}

export async function confirmTwin(otherId: string) {
  const user = await currentUser();
  if (!user || user.id === otherId || !UUID.test(otherId)) return;
  const [row] = await sql<{ campaign: string }[]>`SELECT campaign FROM users WHERE id = ${user.id}`;
  await confirmPair(user.id, otherId, row?.campaign ?? "direct");
  refresh();
}

export async function deleteMe() {
  const user = await currentUser();
  if (user) await sql`DELETE FROM users WHERE id = ${user.id}`;
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/");
}

/** Landing visit. Receives only the `ref` value; the campaign is normalized against the allowlist. */
export async function trackVisit(ref: string | null) {
  const store = await cookies();
  let campaign: string;
  if (ref) {
    campaign = normalizeCampaign(ref.slice(0, 64));
    store.set(CAMPAIGN_COOKIE, campaign, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });
  } else {
    campaign = campaignFromCookie(store.get(CAMPAIGN_COOKIE)?.value);
  }
  await increment(sql, "landing_visit", campaign);
}

export async function trackEvent(event: string) {
  if (!isClientEvent(event)) return;
  await increment(sql, event, await currentCampaign());
}
