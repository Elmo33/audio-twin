import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Submission } from "@/lib/types";

const req = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.77" }),
  cookies: async () => ({
    get: (name: string) => (req.cookies.has(name) ? { value: req.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void req.cookies.set(name, value),
    delete: (name: string) => void req.cookies.delete(name),
  }),
}));

const { sql } = await import("@/lib/db");
const { SESSION_COOKIE, currentUser, hashToken, sessionTokenForLink, userForToken } = await import("@/lib/data");
const { runNotify, runPerfect, saveNotifyEmail, stopByToken, isEmailToken, getNotify, MIN_GAP_HOURS, EMAIL_SIGNIN_TTL_DAYS } =
  await import("@/lib/notify");
const { submitProfiles } = await import("@/lib/submit");
const { confirmPair, dismissPair } = await import("@/lib/pairs");
const { matchEmail } = await import("@/lib/email-template");
type OutgoingEmail = import("@/lib/notify").OutgoingEmail;

const ALIAS = "notify-test";
const CITY = 990202;

async function makeUser(alias = ALIAS) {
  const token = randomBytes(12).toString("base64url");
  const [{ id }] = await sql<{ id: string }[]>`
    INSERT INTO users (token_hash, alias) VALUES (${hashToken(token)}, ${alias}) RETURNING id`;
  return { id, token };
}

function collect() {
  const sent: OutgoingEmail[] = [];
  return { sent, send: async (e: OutgoingEmail) => void sent.push(e) };
}

const tokenFrom = (url: string) => url.split("/").pop()!;

describe("match emails", () => {
  beforeAll(async () => {
    await sql`
      INSERT INTO cities (id, name, ascii_name, country, geog)
      VALUES (${CITY}, 'Mailville', 'Mailville', 'US', ST_MakePoint(1, 1)::geography)
      ON CONFLICT (id) DO NOTHING`;
  });
  beforeEach(() => req.cookies.clear());
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
    await sql`DELETE FROM cities WHERE id = ${CITY}`;
    await sql.end();
  });

  it("emails once about a yes, with a working sign-in and nothing about the other person", async () => {
    const [me, them] = [await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, me.id, "me@example.com", "direct");
    await confirmPair(them.id, me.id, "direct");

    const { sent, send } = collect();
    expect(await runNotify(send, 10)).toEqual({ sent: 1, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("me@example.com");
    expect(sent[0].subject).toBe("Someone thinks you're their audio twin 🎧");

    // the button signs in to this card, on a device that never had it
    const signIn = sent[0].text.match(/\/r\/([\w-]+)/)![1];
    expect((await userForToken(signIn))?.id).toBe(me.id);
    req.cookies.set(SESSION_COOKIE, signIn);
    expect((await currentUser())?.id).toBe(me.id);

    // not again on the next run: nothing new
    const again = collect();
    expect(await runNotify(again.send, 10)).toEqual({ sent: 0, failed: 0 });
  });

  it("waits a day between emails, and stops at the cap", async () => {
    const me = await makeUser();
    await saveNotifyEmail(sql, me.id, "cap@example.com", "direct");
    const mine = async (send: (e: OutgoingEmail) => Promise<void>) => {
      await runNotify(send, 10);
    };

    for (let i = 0; i < 4; i++) {
      const other = await makeUser();
      await confirmPair(other.id, me.id, "direct");
      const { sent, send } = collect();
      await mine(send);
      expect(sent.filter((e) => e.to === "cap@example.com")).toHaveLength(i < 3 ? 1 : 0);
      // a new yes right away isn't emailed: less than a day since the last email
      const soon = await makeUser();
      await confirmPair(soon.id, me.id, "direct");
      const second = collect();
      await mine(second.send);
      expect(second.sent.filter((e) => e.to === "cap@example.com")).toHaveLength(0);
      // pretend a day went by
      await sql`
        UPDATE notify_emails SET last_sent_at = last_sent_at - make_interval(hours => ${MIN_GAP_HOURS + 1})
        WHERE user_id = ${me.id}`;
      await sql`UPDATE confirmations SET created_at = created_at - make_interval(hours => ${MIN_GAP_HOURS + 1}) WHERE to_user = ${me.id}`;
    }
  });

  it("skips yeses already answered or hidden", async () => {
    const [me, a, b] = [await makeUser(), await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, me.id, "answered@example.com", "direct");
    await confirmPair(a.id, me.id, "direct");
    await confirmPair(me.id, a.id, "direct"); // answered
    await confirmPair(b.id, me.id, "direct");
    await dismissPair(me.id, b.id); // hidden

    const { sent, send } = collect();
    await runNotify(send, 10);
    expect(sent.filter((e) => e.to === "answered@example.com")).toHaveLength(0);
  });

  it("gives the email back when sending fails, and tries again next run", async () => {
    const [me, them] = [await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, me.id, "flaky@example.com", "direct");
    await confirmPair(them.id, me.id, "direct");

    const failing = async (e: OutgoingEmail) => {
      if (e.to === "flaky@example.com") throw new Error("down");
    };
    const r = await runNotify(failing, 10);
    expect(r.failed).toBeGreaterThanOrEqual(1);
    const [{ sent_count, last_sent_at }] = await sql`SELECT sent_count, last_sent_at FROM notify_emails WHERE user_id = ${me.id}`;
    expect(sent_count).toBe(0);
    expect(last_sent_at).toBeNull();
    // the sign-in token made for the failed email doesn't linger
    expect((await sql`SELECT 1 FROM sessions WHERE user_id = ${me.id}`).length).toBe(0);

    const { sent, send } = collect();
    await runNotify(send, 10);
    expect(sent.filter((e) => e.to === "flaky@example.com")).toHaveLength(1);
  });

  it("never sends more than the limit in one run", async () => {
    for (let i = 0; i < 3; i++) {
      const [me, them] = [await makeUser(), await makeUser()];
      await saveNotifyEmail(sql, me.id, `limit${i}@example.com`, "direct");
      await confirmPair(them.id, me.id, "direct");
    }
    const { sent, send } = collect();
    expect((await runNotify(send, 2)).sent).toBe(2);
    expect(sent).toHaveLength(2);
    expect((await runNotify(collect().send, 0)).sent).toBe(0);
  });

  it("the stop link turns emails off, and the one-off sends only once", async () => {
    const [me, them, more] = [await makeUser(), await makeUser(), await makeUser()];
    await sql`INSERT INTO notify_emails (user_id, email, source, max_sends) VALUES (${me.id}, 'once@example.com', 'contact_once', 1)`;
    await confirmPair(them.id, me.id, "direct");

    const { sent, send } = collect();
    await runNotify(send, 10);
    const mine = sent.filter((e) => e.to === "once@example.com");
    expect(mine).toHaveLength(1);
    expect(mine[0].text).toContain("just this once");

    await sql`UPDATE notify_emails SET last_sent_at = now() - interval '2 days' WHERE user_id = ${me.id}`;
    await confirmPair(more.id, me.id, "direct");
    const again = collect();
    await runNotify(again.send, 10);
    expect(again.sent.filter((e) => e.to === "once@example.com")).toHaveLength(0);

    expect(await stopByToken(tokenFrom(mine[0].unsubscribeUrl))).toBe(true);
    expect(await getNotify(me.id)).toBeNull();
    expect(await stopByToken("not-a-token")).toBe(false);
  });

  it("keeps the stop link apart from the sign-in, and lets the sign-in expire", async () => {
    const [me, them] = [await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, me.id, "links@example.com", "direct");
    await confirmPair(them.id, me.id, "direct");
    const { sent, send } = collect();
    await runNotify(send, 10);
    const mail = sent.find((e) => e.to === "links@example.com")!;
    const signIn = mail.text.match(/\/r\/([\w-]+)/)![1];
    const stop = tokenFrom(mail.unsubscribeUrl);

    // the stop link (also in List-Unsubscribe) can't sign in, and the sign-in can't stop emails
    expect(stop).not.toBe(signIn);
    expect(await userForToken(stop)).toBeNull();
    expect(await sessionTokenForLink(stop)).toBeNull();
    expect(await isEmailToken(signIn)).toBe(false);
    expect(await isEmailToken(stop)).toBe(true);

    // opening the email gives the browser a session of its own, which outlives the email's token
    const cookie = await sessionTokenForLink(signIn);
    expect(cookie).not.toBeNull();
    expect(cookie).not.toBe(signIn);
    const [s] = await sql`SELECT expires_at FROM sessions WHERE token_hash = ${hashToken(signIn)}`;
    const days = (new Date(s.expires_at).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(EMAIL_SIGNIN_TTL_DAYS - 0.1);
    expect(days).toBeLessThanOrEqual(EMAIL_SIGNIN_TTL_DAYS);

    await sql`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = ${hashToken(signIn)}`;
    expect(await userForToken(signIn)).toBeNull();
    expect(await sessionTokenForLink(signIn)).toBeNull();
    expect((await userForToken(cookie!))?.id).toBe(me.id);

    // the stop link still works after the sign-in has expired
    expect(await stopByToken(stop)).toBe(true);
    expect(await getNotify(me.id)).toBeNull();
  });

  it("still stops emails from a link sent before stop links had their own token", async () => {
    const me = await makeUser();
    await saveNotifyEmail(sql, me.id, "old@example.com", "direct");
    const old = randomBytes(12).toString("base64url");
    await sql`INSERT INTO sessions (token_hash, user_id) VALUES (${hashToken(old)}, ${me.id})`;
    expect(await isEmailToken(old)).toBe(true);
    expect(await stopByToken(old)).toBe(true);
    expect(await getNotify(me.id)).toBeNull();
  });

  it("a card's own private link stays the browser's session", async () => {
    const me = await makeUser();
    expect(await sessionTokenForLink(me.token)).toBe(me.token);
    expect(await sessionTokenForLink("nope")).toBeNull();
  });

  it("attributes a new card to the campaign the form sends, not to a cookie", async () => {
    req.cookies.set("twin_ref", "deftones-fanpage");
    const p = {
      city: { id: CITY, name: "Mailville", country: "US" },
      age: 30, star_sign: "Leo", listens: "Evening", joined_month: 1, joined_year: 2015, artist_a: "A", artist_b: "B",
    };
    const card = { twin: p, me: p, alias: ALIAS, consent: true, isAdult: false, campaign: "share" };
    expect(await submitProfiles(card as unknown as Submission)).toBeNull();
    const me = await currentUser();
    const [row] = await sql`SELECT campaign FROM users WHERE id = ${me!.id}`;
    expect(row.campaign).toBe("share");
  });

  it("editing the card while signed in from an email updates it instead of making a new one", async () => {
    const me = await makeUser();
    const emailToken = randomBytes(12).toString("base64url");
    await sql`INSERT INTO sessions (token_hash, user_id) VALUES (${hashToken(emailToken)}, ${me.id})`;
    req.cookies.set(SESSION_COOKIE, emailToken);

    const p = {
      city: { id: CITY, name: "Mailville", country: "US" },
      age: 30, star_sign: "Leo", listens: "Evening", joined_month: 1, joined_year: 2015, artist_a: "A", artist_b: "B",
    };
    const card = { twin: p, me: p, alias: ALIAS, consent: true, isAdult: false, notifyEmail: "edit@example.com" };
    const before = (await sql`SELECT count(*)::int AS n FROM users WHERE alias = ${ALIAS}`)[0].n;
    expect(await submitProfiles(card as unknown as Submission)).toBeNull();
    expect((await sql`SELECT count(*)::int AS n FROM users WHERE alias = ${ALIAS}`)[0].n).toBe(before);
    expect((await getNotify(me.id))?.email).toBe("edit@example.com");

    // an older form without the field leaves it alone; null turns it off
    expect(await submitProfiles({ ...card, notifyEmail: undefined } as unknown as Submission)).toBeNull();
    expect((await getNotify(me.id))?.email).toBe("edit@example.com");
    expect(await submitProfiles({ ...card, notifyEmail: null } as unknown as Submission)).toBeNull();
    expect(await getNotify(me.id)).toBeNull();
  });

  it("announces a perfect twin once, to each side that hasn't answered, before any yes", async () => {
    const [a, b, c] = [await makeUser(), await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, a.id, "pa@example.com", "direct");
    await saveNotifyEmail(sql, b.id, "pb@example.com", "direct");
    await saveNotifyEmail(sql, c.id, "pc@example.com", "direct");
    const pairs = [
      { a: a.id, b: b.id, met: false, twoWay: true },
      { a: a.id, b: c.id, met: false, twoWay: false }, // one-way: not announced
    ];

    const { sent, send } = collect();
    expect(await runPerfect(send, 10, pairs)).toEqual({ sent: 2, failed: 0 });
    const mine = sent.filter((e) => e.to.startsWith("p")).map((e) => e.to).sort();
    expect(mine).toEqual(["pa@example.com", "pb@example.com"]);
    expect(sent[0].subject).toBe("We found your perfect audio twin 💯");
    expect(sent[0].text).toContain("Neither of you has said yes yet.");

    // never the same twin twice, even after the daily gap
    await sql`UPDATE notify_emails SET last_sent_at = now() - interval '2 days' WHERE user_id IN (${a.id}, ${b.id})`;
    const again = collect();
    expect((await runPerfect(again.send, 10, pairs)).sent).toBe(0);
  });

  it("skips a perfect twin someone already said yes to, and met pairs", async () => {
    const [a, b, c, d] = [await makeUser(), await makeUser(), await makeUser(), await makeUser()];
    for (const [u, e] of [[a, "qa"], [b, "qb"], [c, "qc"], [d, "qd"]] as const)
      await saveNotifyEmail(sql, u.id, `${e}@example.com`, "direct");
    await confirmPair(a.id, b.id, "direct"); // a said yes: only b still needs telling
    const { sent, send } = collect();
    await runPerfect(send, 10, [
      { a: a.id, b: b.id, met: false, twoWay: true },
      { a: c.id, b: d.id, met: true, twoWay: true },
    ]);
    expect(sent.filter((e) => e.to.startsWith("q")).map((e) => e.to)).toEqual(["qb@example.com"]);
  });

  it("escapes the nickname in the email", () => {
    const e = matchEmail({ alias: "<b>x</b>", twins: 2, cousins: 1, once: false, perfect: false, signInUrl: "https://s/r/t", stopUrl: "https://s/u/t" });
    expect(e.subject).toBe("2 people think you could be their audio twin 🎧");
    expect(e.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(e.html).not.toContain("<b>x</b>");
    expect(e.text).toContain("1 more would like to be audio cousins");
  });
});
