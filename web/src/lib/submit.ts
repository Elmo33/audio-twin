import "server-only";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { sql } from "@/lib/db";
import { SESSION_COOKIE, SESSION_FLAG_COOKIE, atLimit, currentUser, forgetCandidates, hashToken, rateLimited } from "@/lib/data";
import { hashIp, ipBucket } from "@/lib/ip";
import { increment } from "@/lib/analytics";
import { normalizeCampaign } from "@/lib/campaigns";
import { cardCookieMaxAge } from "@/lib/session-flag";
import { deleteExpiredCards, policyFromForm, setNews, type Policy } from "@/lib/policy";
import {
  ageOk,
  SUBMIT_KEY,
  cleanEmail,
  cleanProfile,
  cleanString,
  validateProfiles,
  type SubmitError,
  type SubmitNotice,
} from "@/lib/validate";
import { optInLimited, saveNotifyEmail } from "@/lib/notify";
import type { Submission } from "@/lib/types";

// New cards per network per minute. Loose enough for a group signing up on the same wifi or a
// carrier that puts many phones behind one address; it only stops floods from one machine.
export const SUBMIT_LIMIT = 20;
const SUBMIT_WINDOW_SEC = 60;
// A second, longer window so a steady trickle from one network can't run all day at the minute limit
// (28,800 cards). High enough for a campus or a mobile carrier address that many real people share.
export const SUBMIT_DAY_LIMIT = 1_000;
const DAY_SEC = 86_400;
// Every attempt, saved or not, so requests that fail inside the save still can't flood the DB.
// Looser than the save limit so a few failed tries never lock anyone out.
export const ATTEMPT_LIMIT = SUBMIT_LIMIT * 3;
// Edits per card per hour. Plenty for fixing typos; stops a script from rewriting its card over and
// over to see which values other people's cards hold (matches show a value only when it agrees).
export const EDIT_LIMIT = 30;
const EDIT_WINDOW_SEC = 3_600;

// The form stops waiting after 30s (SUBMIT_TIMEOUT_MS). A save that isn't done by this point is rolled
// back rather than committed, so a save the form gave up on rarely lands. One that lands anyway (its
// commit was slow, or the response was lost) is caught by the submission key below.
export const SAVE_DEADLINE_MS = 20_000;

// A new card carries a random key the form keeps until the save succeeds. A retry with the same key
// updates the card the first try saved, instead of adding a duplicate, and takes over its session
// (the first try's cookie never arrived). Only honoured for this long after the card was created:
// retries come within minutes, and the window limits what a leaked key can do.
const SUBMIT_KEY_TTL_SEC = 600;

class OverLimit extends Error {}
class SaveTimeout extends Error {
  code = "SAVE_TIMEOUT";
}

const ADJ = ["Velvet", "Neon", "Lo-fi", "Midnight", "Electric", "Cosmic", "Vinyl", "Golden", "Static", "Echo"];
const NOUN = ["Otter", "Fox", "Moth", "Heron", "Lynx", "Comet", "Panda", "Raven", "Koi", "Owl"];
const randomAlias = () =>
  `${ADJ[randomBytes(1)[0] % ADJ.length]} ${NOUN[randomBytes(1)[0] % NOUN.length]}`;

/** The hashed network (ipBucket) the request came from, for rate limits. */
export async function clientNetwork() {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  return hashIp(ipBucket(ip));
}

/**
 * Saves both cards and sets the session cookie. Returns a validation/rate-limit error, null on success,
 * or a notice when the card was saved but something it asked for wasn't done.
 */
export async function submitProfiles(input: Submission): Promise<SubmitError | SubmitNotice | null> {
  const deadline = Date.now() + SAVE_DEADLINE_MS;
  const twin = cleanProfile(input?.twin);
  const me = cleanProfile(input?.me);
  const invalid = validateProfiles(twin, me);
  if (invalid) return invalid;
  if (!ageOk(me.age)) return { error: "too_young" };
  if (input?.consent !== true) return { error: "consent" };

  const isAdult = input?.isAdult === true && ageOk(me.age);
  const alias = cleanString(input?.alias, 32) ?? randomAlias();
  const contact = isAdult ? cleanString(input?.contact, 120) : null;
  const submitKey = typeof input?.submitKey === "string" && SUBMIT_KEY.test(input.submitKey) ? input.submitKey : null;
  // undefined (an older form that doesn't know the field) leaves match emails as they are.
  const notifyEmail = input?.notifyEmail === undefined ? undefined : cleanEmail(input.notifyEmail);
  // The privacy policy the form showed. Only used for a new card: an existing card keeps its own.
  const formPolicy = policyFromForm(input?.policy);
  // undefined (an older form) leaves news emails as they are.
  const news = input?.news === undefined ? undefined : input.news === true;

  const existing = await currentUser();
  const store = await cookies();
  // Only used for a new card: an existing card keeps the campaign it was created with.
  const campaign = normalizeCampaign(typeof input?.campaign === "string" ? input.campaign.slice(0, 64) : null);
  // Counts real people turned away by the save limits, to tell whether they're too tight. Never fails
  // the request. Not counted for the attempt limit, which only floods reach, so a flood adds no writes.
  const limited = async () => {
    await increment(sql, "submit_rate_limited", campaign).catch(() => {});
    return { error: "rate_limited" } as const;
  };
  // New cards are limited per network; edits per card.
  if (existing && (await rateLimited(sql, `edit:${existing.id}`, EDIT_LIMIT, EDIT_WINDOW_SEC))) {
    await increment(sql, "edit_rate_limited", campaign).catch(() => {});
    return { error: "edit_limited" };
  }
  let limitKey: string | null = null;
  const bucket = await clientNetwork();
  if (!existing) {
    limitKey = `submit:${bucket}`;
    if (await rateLimited(sql, `submit:try:${bucket}`, ATTEMPT_LIMIT, SUBMIT_WINDOW_SEC)) return { error: "rate_limited" };
    // Turns a flood away before any work. The count itself is taken below, with the save.
    if (
      (await atLimit(limitKey, SUBMIT_LIMIT, SUBMIT_WINDOW_SEC)) ||
      (await atLimit(`${limitKey}:day`, SUBMIT_DAY_LIMIT, DAY_SEC))
    )
      return limited();
  }
  const token = existing?.token ?? randomBytes(24).toString("base64url");
  // People with a session already update their card through it, so only new cards use the key.
  const keyHash = !existing && submitKey ? hashToken(submitKey) : null;

  await deleteExpiredCards(sql);
  await sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`;

  if (Date.now() > deadline) throw new SaveTimeout();
  let savedId: string | undefined;
  let savedPolicy: Policy = formPolicy;
  let notifyLimited = false;
  try {
    await sql.begin(async (tx) => {
      // An expired key starts a new card: free it from the old one first.
      if (keyHash)
        await tx`
          UPDATE users SET submit_key_hash = NULL
          WHERE submit_key_hash = ${keyHash} AND created_at < now() - make_interval(secs => ${SUBMIT_KEY_TTL_SEC})`;
      // Someone with a session updates their card by id: they may be signed in with an extra token
      // from a match email (the sessions table), which isn't users.token_hash. If the card was deleted
      // meanwhile, this updates nothing and the insert below makes a new one, as it always has.
      const [updated] = existing
        ? await tx<{ id: string; inserted: boolean; policy: Policy }[]>`
            UPDATE users SET alias = ${alias}, contact = ${contact}, is_adult = ${isAdult}, last_seen_at = now()
            WHERE id = ${existing.id}
            RETURNING id, false AS inserted, policy`
        : [];
      // A concurrent retry waits here on the first try's row and, once that commits, updates it.
      // A retry that lands on its first try's card keeps that card's policy (set by the first insert).
      const [{ id, inserted, policy }] = updated
        ? [updated]
        : keyHash
        ? await tx<{ id: string; inserted: boolean; policy: Policy }[]>`
            INSERT INTO users (token_hash, alias, contact, is_adult, campaign, submit_key_hash, policy, last_seen_at)
            VALUES (${hashToken(token)}, ${alias}, ${contact}, ${isAdult}, ${campaign}, ${keyHash}, ${formPolicy}, now())
            ON CONFLICT (submit_key_hash) DO UPDATE
              SET token_hash = EXCLUDED.token_hash, alias = EXCLUDED.alias, contact = EXCLUDED.contact,
                  is_adult = EXCLUDED.is_adult, last_seen_at = now()
            RETURNING id, (xmax = 0) AS inserted, policy`
        : await tx<{ id: string; inserted: boolean; policy: Policy }[]>`
            INSERT INTO users (token_hash, alias, contact, is_adult, campaign, policy, last_seen_at)
            VALUES (${hashToken(token)}, ${alias}, ${contact}, ${isAdult}, ${campaign}, ${formPolicy}, now())
            ON CONFLICT (token_hash) DO UPDATE
              SET alias = EXCLUDED.alias, contact = EXCLUDED.contact, is_adult = EXCLUDED.is_adult, last_seen_at = now()
            RETURNING id, (xmax = 0) AS inserted, policy`;
      savedId = id;
      savedPolicy = policy;
      // A new or changed address counts toward its network's daily limit. Over it, the card is still
      // saved, with match emails left as they were.
      notifyLimited = !!notifyEmail && (await optInLimited(tx, id, notifyEmail, bucket));
      if (notifyEmail !== undefined && !notifyLimited) await saveNotifyEmail(tx, id, notifyEmail, campaign);
      // News emails go to the match-email address, so they're on only alongside it (and only on v2,
      // which setNews checks). Turning match emails off turns news off too.
      if (!notifyLimited && (news !== undefined || notifyEmail === null)) await setNews(tx, id, !!news && !!notifyEmail);

      for (const [kind, p] of [["twin", twin], ["me", me]] as const) {
        const { city, ...rest } = p;
        const row = { user_id: id, kind, city_id: city?.id ?? null, ...rest };
        await tx`
          INSERT INTO profiles ${tx(row)}
          ON CONFLICT (user_id, kind) DO UPDATE SET ${tx(row, Object.keys(rest).concat("city_id") as (keyof typeof row)[])}`;
      }

      // Counted inside the transaction, so a save that fails doesn't use up the limit, and near the
      // end, so the network's counter row is locked only briefly. Going over the limit throws, which
      // rolls the whole save back. A retry that updated its first try's card isn't a new card.
      if (
        limitKey &&
        inserted &&
        ((await rateLimited(tx, limitKey, SUBMIT_LIMIT, SUBMIT_WINDOW_SEC)) ||
          (await rateLimited(tx, `${limitKey}:day`, SUBMIT_DAY_LIMIT, DAY_SEC)))
      )
        throw new OverLimit();

      // Inside the transaction: only counted if the card is actually persisted. Edits aren't new cards.
      // The last statement, because every new card in a campaign updates this one row: it stays
      // locked until the commit, and saves site-wide wait their turn on it.
      if (inserted) await increment(tx, "card_submitted", campaign);
      // The last step before the commit. Past the deadline, roll back instead of committing.
      if (Date.now() > deadline) throw new SaveTimeout();
    });
  } catch (err) {
    if (err instanceof OverLimit) return limited();
    throw err;
  }

  // The saved card changes who this person matches, so their cached match list is dropped now.
  if (savedId) forgetCandidates(savedId);

  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: cardCookieMaxAge(savedPolicy),
    path: "/",
  });
  // Readable by the page (unlike the session itself), so the static /find knows to load the saved card.
  store.set(SESSION_FLAG_COOKIE, "1", {
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: cardCookieMaxAge(savedPolicy),
    path: "/",
  });
  if (notifyLimited) {
    await increment(sql, "notify_rate_limited", campaign).catch(() => {});
    return { notice: "notify_limited" };
  }
  return null;
}
