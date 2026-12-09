import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Submission } from "@/lib/types";

const IP = "203.0.113.77";
const req = vi.hoisted(() => ({ cookies: new Map<string, string>(), ip: "203.0.113.77" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": req.ip }),
  cookies: async () => ({
    get: (name: string) => (req.cookies.has(name) ? { value: req.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void req.cookies.set(name, value),
    delete: (name: string) => void req.cookies.delete(name),
  }),
}));

const { sql } = await import("@/lib/db");
const { SESSION_COOKIE, currentUser, hashToken, sessionTokenForLink, userForToken } = await import("@/lib/data");
const {
  runNotify,
  RejectedAddress,
  runPerfect,
  saveNotifyEmail,
  stopByToken,
  isEmailToken,
  getNotify,
  MIN_GAP_HOURS,
  EMAIL_SIGNIN_TTL_DAYS,
  NOTIFY_OPTIN_LIMIT,
  sentToday,
} = await import("@/lib/notify");
const { submitProfiles } = await import("@/lib/submit");
const { setMatchEmails } = await import("@/app/actions");
const { GET: openLink } = await import("@/app/r/[token]/route");
const { confirmPair, dismissPair } = await import("@/lib/pairs");
const { matchEmail } = await import("@/lib/email-template");
const { saveYesBacksSeen } = await import("@/lib/visits");
const { confirmedWithMe } = await import("@/lib/data");
const { hashIp, ipBucket } = await import("@/lib/ip");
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
const signInFrom = (e: OutgoingEmail) => e.text.match(/\/r\/([\w-]+)/)![1];
const to = (sent: OutgoingEmail[], address: string) => sent.filter((e) => e.to === address);

/** Opens a sign-in link in a browser without a card, the way /r/<token> does. */
const open = (token: string) =>
  openLink(new Request(`http://localhost/r/${token}`), { params: Promise.resolve({ token }) } as Parameters<typeof openLink>[1]);

/** An address its owner has confirmed, so the per-card limits are all that apply. */
const confirmed = (email: string) => sql`
  INSERT INTO notify_addresses (address_hash, confirmed_at) VALUES (address_hash(${email}), now())
  ON CONFLICT (address_hash) DO UPDATE SET confirmed_at = now()`;

/** Pretends a day has gone by for these cards' emails and yeses. */
async function dayLater(...ids: string[]) {
  await sql`
    UPDATE notify_emails SET last_sent_at = last_sent_at - make_interval(hours => ${MIN_GAP_HOURS + 1})
    WHERE user_id IN ${sql(ids)} AND last_sent_at IS NOT NULL`;
  await sql`
    UPDATE confirmations SET created_at = created_at - make_interval(hours => ${MIN_GAP_HOURS + 1})
    WHERE to_user IN ${sql(ids)}`;
}

// The rate-limit rows of every network these tests use, so a quick re-run starts from zero.
const networks = [IP, "198.51.100.40", "198.51.100.41"]
  .map((ip) => hashIp(ipBucket(ip)))
  .flatMap((b) => [`notify:${b}`, `submit:${b}`, `submit:${b}:day`, `submit:try:${b}`]);

describe("match emails", () => {
  beforeAll(async () => {
    await sql`
      INSERT INTO cities (id, name, ascii_name, country, geog)
      VALUES (${CITY}, 'Mailville', 'Mailville', 'US', ST_MakePoint(1, 1)::geography)
      ON CONFLICT (id) DO NOTHING`;
    // Kept by address, not card, so earlier runs' rows would outlive their cards. The test DB only.
    await sql`DELETE FROM notify_addresses`;
    await sql`DELETE FROM rate_limits WHERE key IN ${sql(networks)}`;
  });
  beforeEach(() => {
    req.cookies.clear();
    req.ip = IP;
  });
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
    await sql`DELETE FROM cities WHERE id = ${CITY}`;
    await sql`DELETE FROM notify_addresses`;
    await sql`DELETE FROM rate_limits WHERE key IN ${sql(networks)}`;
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
    await confirmed("cap@example.com");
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

  it("tells whoever said yes first that the other said yes back, once, and not if they've been back to see", async () => {
    const [me, them, seen, late] = [await makeUser(), await makeUser(), await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, me.id, "back@example.com", "direct");
    await saveNotifyEmail(sql, seen.id, "seen@example.com", "direct");
    await saveNotifyEmail(sql, late.id, "late@example.com", "direct");
    await confirmed("back@example.com");
    // I say yes first; nothing to send while they haven't answered
    await confirmPair(me.id, them.id, "direct");
    await confirmPair(seen.id, them.id, "direct");
    const before = collect();
    await runNotify(before.send, 10);
    expect(to(before.sent, "back@example.com")).toHaveLength(0);

    // they answer: I'm told, with nothing about who, and no "say yes too" (I already did)
    await confirmPair(them.id, me.id, "direct");
    await confirmPair(them.id, seen.id, "direct");
    // `seen` opened their matches after the yes back (not the day's first visit, which is the only one
    // saveVisit moves last_seen_at on), so there's nothing left to tell them
    await sql`UPDATE users SET last_seen_at = now() - interval '1 hour' WHERE id = ${seen.id}`;
    await saveYesBacksSeen(seen.id, sql);
    // and it writes nothing for a card with no yes back waiting
    const lastSeen = async () => (await sql`SELECT last_seen_at FROM users WHERE id = ${them.id}`)[0].last_seen_at;
    const was = await lastSeen();
    await saveYesBacksSeen(them.id, sql);
    expect(await lastSeen()).toEqual(was);
    // `late` answered second: they saw the match the moment they said yes
    await confirmPair(them.id, late.id, "direct");
    await sql`UPDATE confirmations SET created_at = created_at - interval '1 hour' WHERE from_user = ${them.id} AND to_user = ${late.id}`;
    await confirmPair(late.id, them.id, "direct");

    const { sent, send } = collect();
    await runNotify(send, 10);
    const [mail, ...more] = to(sent, "back@example.com");
    expect(more).toHaveLength(0);
    expect(mail.subject).toBe("Your audio twin said yes back 🎧");
    expect(mail.text).toContain("someone you said yes to on Audio Twin has said yes back");
    expect(mail.text).not.toContain("say yes too");
    expect(mail.text).not.toContain(ALIAS);
    expect((await userForToken(signInFrom(mail)))?.id).toBe(me.id);
    expect(to(sent, "seen@example.com")).toHaveLength(0);
    expect(to(sent, "late@example.com")).toHaveLength(0);

    // not again, even a day later: nothing new since that email
    await sql`
      UPDATE notify_emails SET last_sent_at = last_sent_at - make_interval(hours => ${MIN_GAP_HOURS + 1})
      WHERE user_id = ${me.id}`;
    await sql`UPDATE confirmations SET created_at = created_at - make_interval(hours => ${MIN_GAP_HOURS + 2}) WHERE to_user = ${me.id}`;
    const again = collect();
    await runNotify(again.send, 10);
    expect(to(again.sent, "back@example.com")).toHaveLength(0);
  });

  it("lists who you've both said yes with, the yes back marked new, for the email's button to land on", async () => {
    const [me, back, first, cousin, hidden, oneWay] = await Promise.all([1, 2, 3, 4, 5, 6].map(() => makeUser()));
    const user = { ...me, alias: ALIAS, contact: null, is_adult: true, policy: 1 as const, token: "" };
    await confirmPair(me.id, back.id, "direct");
    await confirmPair(back.id, me.id, "direct"); // they said yes back: the news
    await confirmPair(first.id, me.id, "direct");
    await confirmPair(me.id, first.id, "direct"); // I answered second: I saw it then
    await confirmPair(me.id, cousin.id, "direct", { kind: "cousin" });
    await confirmPair(cousin.id, me.id, "direct");
    await sql`UPDATE confirmations SET created_at = created_at - interval '8 days' WHERE from_user = ${cousin.id} AND to_user = ${me.id}`;
    await sql`UPDATE confirmations SET created_at = created_at - interval '9 days' WHERE from_user = ${me.id} AND to_user = ${cousin.id}`;
    await confirmPair(me.id, hidden.id, "direct");
    await confirmPair(hidden.id, me.id, "direct");
    await sql`INSERT INTO dismissals (from_user, to_user) VALUES (${me.id}, ${hidden.id})`;
    await confirmPair(oneWay.id, me.id, "direct"); // unanswered: that's the "waiting on you" list

    const list = await confirmedWithMe(user);
    expect(list.map((c) => [c.id, c.kind, c.fresh]).sort()).toEqual(
      [
        [back.id, "twin", true],
        [first.id, "twin", false],
        [cousin.id, "cousin", false], // a yes back, but over a week old
      ].sort(),
    );
  });

  it("words a yes back by what the pair became, next to anyone still waiting", () => {
    const base = { once: false, perfect: false, unconfirmed: false, signInUrl: "https://s/r/t", stopUrl: "https://s/u/t", policy: 1 as const };
    const cousin = matchEmail({ ...base, twins: 0, cousins: 0, backs: 1, backTwins: 0 });
    expect(cousin.subject).toBe("Your audio cousin said yes back 🎧");
    expect(cousin.text).not.toContain("would like to be your audio cousin");
    const both = matchEmail({ ...base, twins: 1, cousins: 0, backs: 2, backTwins: 1 });
    expect(both.subject).toBe("Your audio twin said yes back 🎧");
    expect(both.text).toContain("2 people you said yes to on Audio Twin have said yes back");
    expect(both.text).toContain("someone on Audio Twin says you're their twin");
    expect(both.text).toContain("say yes too");
    // the perfect-twin email is about someone neither has answered, so a yes back never rides on it
    expect(matchEmail({ ...base, perfect: true, twins: 1, cousins: 0, backs: 1, backTwins: 1 }).subject).toBe("We found your perfect audio twin 💯");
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

  it("stops, instead of retrying every run, when the email service refuses the address", async () => {
    const [me, them] = [await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, me.id, "refused@example.com", "direct");
    await confirmPair(them.id, me.id, "direct");

    const refusing = async (e: OutgoingEmail) => {
      if (e.to === "refused@example.com") throw new RejectedAddress("Resend 422: Invalid `to` field");
    };
    expect((await runNotify(refusing, 10)).failed).toBeGreaterThanOrEqual(1);
    const [{ sent_count, max_sends }] = await sql`SELECT sent_count, max_sends FROM notify_emails WHERE user_id = ${me.id}`;
    expect(sent_count).toBe(max_sends);
    expect((await sql`SELECT 1 FROM sessions WHERE user_id = ${me.id}`).length).toBe(0);

    // a later yes doesn't bring it back to fail again
    await confirmPair((await makeUser()).id, me.id, "direct");
    const { sent, send } = collect();
    await runNotify(send, 10);
    expect(sent.filter((e) => e.to === "refused@example.com")).toHaveLength(0);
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

  it("greets without the card's nickname, and escapes what it puts in", async () => {
    const e = matchEmail({
      twins: 2, cousins: 1, once: false, perfect: false, unconfirmed: false,
      signInUrl: "https://s/r/t?a=1&b=<2>", stopUrl: "https://s/u/t", policy: 1,
    });
    expect(e.subject).toBe("2 people think you could be their audio twin 🎧");
    expect(e.text).toMatch(/^Hi there, 2 people/);
    expect(e.html).toContain("Hi there, 2 people");
    expect(e.html).toContain("https://s/r/t?a=1&amp;b=&lt;2&gt;");
    expect(e.text).toContain("1 more would like to be audio cousins");

    // a real email: whoever made the card chose both its nickname and the address
    const [me, them] = [await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, me.id, "greet@example.com", "direct");
    await confirmPair(them.id, me.id, "direct");
    const { sent, send } = collect();
    await runNotify(send, 10);
    const [mail] = to(sent, "greet@example.com");
    expect(mail.text).toMatch(/^Hi there, /);
    expect(mail.text).not.toContain(ALIAS);
    expect(mail.html).not.toContain(ALIAS);
  });

  it("keys addresses by the same hash as the rest of the site, ignoring case and spaces", async () => {
    const [{ h }] = await sql<{ h: string }[]>`SELECT address_hash(' Some.One@Example.COM ') AS h`;
    expect(h).toBe(hashToken("some.one@example.com"));
  });

  it("emails an address nobody has confirmed once, across all its cards", async () => {
    const [a, b, ya, yb] = [await makeUser(), await makeUser(), await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, a.id, "Shared@Example.com", "direct");
    await saveNotifyEmail(sql, b.id, "shared@example.com ", "direct");
    await confirmPair(ya.id, a.id, "direct");
    await confirmPair(yb.id, b.id, "direct");
    const shared = (sent: OutgoingEmail[]) => sent.filter((e) => e.to.trim().toLowerCase() === "shared@example.com");

    const first = collect();
    await runNotify(first.send, 10);
    expect(shared(first.sent)).toHaveLength(1);
    // it says why, in both parts
    expect(shared(first.sent)[0].text).toContain("Someone entered this address on Audio Twin.");
    expect(shared(first.sent)[0].html).toContain("Someone entered this address on Audio Twin.");

    // nothing more, from either card, a day later with new yeses, or as a perfect twin
    await dayLater(a.id, b.id);
    for (const u of [a, b]) await confirmPair((await makeUser()).id, u.id, "direct");
    const again = collect();
    await runNotify(again.send, 10);
    expect(shared(again.sent)).toHaveLength(0);
    const perfect = collect();
    expect((await runPerfect(perfect.send, 10, [{ a: a.id, b: b.id, met: false, twoWay: true }])).sent).toBe(0);
  });

  it("sends an unconfirmed address one email when two runs claim at once", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    for (const u of [a, b]) {
      await saveNotifyEmail(sql, u.id, "race@example.com", "direct");
      await confirmPair((await makeUser()).id, u.id, "direct");
    }
    const [x, y] = [collect(), collect()];
    await Promise.all([runNotify(x.send, 10), runNotify(y.send, 10)]);
    expect(to([...x.sent, ...y.sent], "race@example.com")).toHaveLength(1);
  });

  it("sends an unconfirmed address one perfect-twin email, though both its cards were due when the run began", async () => {
    // runPerfect picks everyone due first and claims them one by one, so the claim itself must refuse
    // the second card once the first has used the address's email
    const [a, b, x, y] = [await makeUser(), await makeUser(), await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, a.id, "twice@example.com", "direct");
    await saveNotifyEmail(sql, b.id, "twice@example.com", "direct");
    const { sent, send } = collect();
    const r = await runPerfect(send, 10, [
      { a: a.id, b: x.id, met: false, twoWay: true },
      { a: b.id, b: y.id, met: false, twoWay: true },
    ]);
    expect(r.sent).toBe(1);
    expect(to(sent, "twice@example.com")).toHaveLength(1);
    expect(to(sent, "twice@example.com")[0].text).toContain("Someone entered this address on Audio Twin.");
  });

  it("gives the address its one email back when that email fails", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    await sql`INSERT INTO notify_addresses (address_hash) VALUES (address_hash('retry@example.com'))`;
    await saveNotifyEmail(sql, a.id, "retry@example.com", "direct");
    await confirmPair(b.id, a.id, "direct");
    await runNotify(async (e) => {
      if (e.to === "retry@example.com") throw new Error("down");
    }, 10);
    const [row] = await sql`SELECT first_sent_at FROM notify_addresses WHERE address_hash = address_hash('retry@example.com')`;
    expect(row.first_sent_at).toBeNull();
    const { sent, send } = collect();
    await runNotify(send, 10);
    expect(to(sent, "retry@example.com")).toHaveLength(1);
  });

  it("opening the email's sign-in button confirms the address, and the usual limits apply from then on", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    for (const u of [a, b]) {
      await saveNotifyEmail(sql, u.id, "confirm@example.com", "direct");
      await confirmPair((await makeUser()).id, u.id, "direct");
    }
    const first = collect();
    await runNotify(first.send, 10);
    const [mail] = to(first.sent, "confirm@example.com");
    expect(to(first.sent, "confirm@example.com")).toHaveLength(1);

    expect((await open(signInFrom(mail))).status).toBe(307);
    const [row] = await sql`SELECT confirmed_at FROM notify_addresses WHERE address_hash = address_hash('confirm@example.com')`;
    expect(row.confirmed_at).not.toBeNull();

    // the other card's yes now gets its email, and a day later the first card's new yes does too
    const second = collect();
    await runNotify(second.send, 10);
    expect(to(second.sent, "confirm@example.com")).toHaveLength(1);
    expect(to(second.sent, "confirm@example.com")[0].text).not.toContain("Someone entered this address");
    await dayLater(a.id, b.id);
    await confirmPair((await makeUser()).id, a.id, "direct");
    const third = collect();
    await runNotify(third.send, 10);
    expect(to(third.sent, "confirm@example.com")).toHaveLength(1);
  });

  it("confirms the address the email went to, not one the card has switched to since", async () => {
    const [me, them] = [await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, me.id, "mine@example.com", "direct");
    await confirmPair(them.id, me.id, "direct");
    const { sent, send } = collect();
    await runNotify(send, 10);
    const [mail] = to(sent, "mine@example.com");
    await saveNotifyEmail(sql, me.id, "someone-else@example.com", "direct");

    await open(signInFrom(mail));
    const rows = await sql<{ address_hash: string }[]>`
      SELECT address_hash FROM notify_addresses WHERE confirmed_at IS NOT NULL
        AND address_hash IN (address_hash('mine@example.com'), address_hash('someone-else@example.com'))`;
    expect(rows.map((r) => r.address_hash)).toEqual([hashToken("mine@example.com")]);
    // a card's own private link confirms nothing
    await open(me.token);
    const [other] = await sql`SELECT 1 FROM notify_addresses WHERE address_hash = address_hash('someone-else@example.com')`;
    expect(other).toBeUndefined();
  });

  it("doesn't let addresses it can't email take a place in the run or the daily cap", async () => {
    // an address that has had its one email, on three cards whose yeses are the oldest waiting
    await sql`INSERT INTO notify_addresses (address_hash, first_sent_at) VALUES (address_hash('spent@example.com'), now())`;
    const spent = [await makeUser(), await makeUser(), await makeUser()];
    for (const u of spent) {
      await saveNotifyEmail(sql, u.id, "spent@example.com", "direct");
      await confirmPair((await makeUser()).id, u.id, "direct");
    }
    await sql`UPDATE confirmations SET created_at = now() - interval '10 days' WHERE to_user IN ${sql(spent.map((u) => u.id))}`;
    const [fair, them] = [await makeUser(), await makeUser()];
    await saveNotifyEmail(sql, fair.id, "fair@example.com", "direct");
    await confirmPair(them.id, fair.id, "direct");

    const before = await sentToday();
    const { sent, send } = collect();
    expect((await runNotify(send, 1)).sent).toBe(1);
    expect(to(sent, "spent@example.com")).toHaveLength(0);
    expect(await sentToday()).toBe(before + 1);
    const counts = await sql`SELECT sent_count FROM notify_emails WHERE user_id IN ${sql(spent.map((u) => u.id))}`;
    expect(counts.map((r) => r.sent_count)).toEqual([0, 0, 0]);
  });

  it("emails whoever has waited longest first, so a new card doesn't go ahead", async () => {
    const [old, newer] = [await makeUser(), await makeUser()];
    // emailed a month ago, with a yes waiting since: a never-emailed card used to go first
    await saveNotifyEmail(sql, old.id, "waiting@example.com", "direct");
    await confirmed("waiting@example.com");
    await sql`UPDATE notify_emails SET sent_count = 1, last_sent_at = now() - interval '31 days' WHERE user_id = ${old.id}`;
    await confirmPair((await makeUser()).id, old.id, "direct");
    await sql`UPDATE confirmations SET created_at = now() - interval '30 days' WHERE to_user = ${old.id}`;
    await saveNotifyEmail(sql, newer.id, "newcomer@example.com", "direct");
    await confirmPair((await makeUser()).id, newer.id, "direct");

    const { sent, send } = collect();
    await runNotify(send, 1);
    expect(sent.map((e) => e.to)).toEqual(["waiting@example.com"]);
  });

  describe(`turning match emails on: ${NOTIFY_OPTIN_LIMIT} cards per network a day`, () => {
    const p = {
      city: { id: CITY, name: "Mailville", country: "US" },
      age: 30, star_sign: "Leo", listens: "Evening", joined_month: 1, joined_year: 2015, artist_a: "A", artist_b: "B",
    };
    const card = (notifyEmail?: string | null) =>
      ({ twin: p, me: p, alias: ALIAS, consent: true, isAdult: false, notifyEmail }) as unknown as Submission;
    const newVisitor = (ip: string) => {
      req.ip = ip;
      req.cookies.clear();
    };
    const form = (email: string) => {
      const f = new FormData();
      f.set("email", email);
      return f;
    };

    it("saves the card over the limit, but leaves match emails off and says so", async () => {
      for (let i = 0; i < NOTIFY_OPTIN_LIMIT; i++) {
        newVisitor("198.51.100.40");
        expect(await submitProfiles(card(`optin${i}@example.com`))).toBeNull();
        expect((await getNotify((await currentUser())!.id))?.email).toBe(`optin${i}@example.com`);
      }
      newVisitor("198.51.100.40");
      expect(await submitProfiles(card("optin-over@example.com"))).toEqual({ notice: "notify_limited" });
      const saved = await currentUser();
      expect(saved).not.toBeNull();
      expect(await getNotify(saved!.id)).toBeNull();

      // the matches page box is limited the same way
      expect(await setMatchEmails(null, form("optin-over@example.com"))).toEqual({ error: "limited" });
      expect(await getNotify(saved!.id)).toBeNull();
      // another network isn't
      req.ip = "198.51.100.41";
      expect(await setMatchEmails(null, form("optin-over@example.com"))).toBeNull();
      expect((await getNotify(saved!.id))?.email).toBe("optin-over@example.com");
    });

    it("only counts a new or changed address, not saving the same one again or turning emails off", async () => {
      newVisitor("198.51.100.40"); // already at the limit from the test above
      req.cookies.set(SESSION_COOKIE, (await makeUser()).token);
      const me = (await currentUser())!;
      await saveNotifyEmail(sql, me.id, "same@example.com", "direct");
      expect(await setMatchEmails(null, form("SAME@example.com"))).toBeNull();
      expect(await submitProfiles(card("same@example.com"))).toBeNull();
      expect(await submitProfiles(card(null))).toBeNull();
      expect(await getNotify(me.id)).toBeNull();
      expect(await submitProfiles(card("same@example.com"))).toEqual({ notice: "notify_limited" });
    });
  });
});
