"use server";

import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { SESSION_COOKIE, currentUser, hashToken, rateLimited } from "@/lib/data";

const RETENTION_DAYS = 60;
import { LISTEN_TIMES, STAR_SIGNS, type Profile, type Submission } from "@/lib/types";

const str = (v: unknown, max = 120) => {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t || null;
};
const int = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const oneOf = <T extends readonly string[]>(v: unknown, list: T) =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? v : null;

function clean(p: Partial<Profile> | undefined): Profile {
  const year = new Date().getFullYear();
  return {
    city: p?.city && Number.isInteger(p.city.id) ? p.city : null,
    age: int(p?.age, 10, 100),
    star_sign: oneOf(p?.star_sign, STAR_SIGNS),
    listens: oneOf(p?.listens, LISTEN_TIMES),
    joined_month: int(p?.joined_month, 1, 12),
    joined_year: int(p?.joined_year, 2008, year),
    artist_a: str(p?.artist_a),
    artist_b: str(p?.artist_b),
    genre: str(p?.genre),
    song: str(p?.song),
    song_artist: str(p?.song_artist),
    play_threshold: int(p?.play_threshold, 1, 100000),
    gifted_song: str(p?.gifted_song),
    gifted_artist: str(p?.gifted_artist),
    gifted_plays: int(p?.gifted_plays, 1, 100000),
  };
}

const ADJ = ["Velvet", "Neon", "Lo-fi", "Midnight", "Electric", "Cosmic", "Vinyl", "Golden", "Static", "Echo"];
const NOUN = ["Otter", "Fox", "Moth", "Heron", "Lynx", "Comet", "Panda", "Raven", "Koi", "Owl"];
const randomAlias = () =>
  `${ADJ[randomBytes(1)[0] % ADJ.length]} ${NOUN[randomBytes(1)[0] % NOUN.length]}`;

const TWIN_REQUIRED: (keyof Profile)[] = [
  "city", "age", "star_sign", "listens", "joined_month", "joined_year",
  "artist_a", "artist_b", "genre", "song", "song_artist", "play_threshold",
];

export async function submitProfiles(input: Submission): Promise<{ error: string } | void> {
  const twin = clean(input?.twin);
  const me = clean(input?.me);

  const missing = TWIN_REQUIRED.filter((k) => twin[k] == null);
  if (missing.length) return { error: `Twin card is missing: ${missing.join(", ")}` };

  const meFields = [me.age, me.star_sign, me.listens, me.joined_year].filter((v) => v != null).length;
  if (!me.city || meFields < 2) return { error: "About you: add your city and at least 2 other fields." };

  const isAdult = input?.isAdult === true && (me.age == null || me.age >= 18);
  const alias = str(input?.alias, 32) ?? randomAlias();
  const contact = isAdult ? str(input?.contact, 120) : null;

  const existing = await currentUser();
  if (!existing) {
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
    if (await rateLimited(`submit:${hashToken(ip)}`, 5, 3600)) {
      return { error: "Too many submissions from your network. Try again in an hour." };
    }
  }
  const token = existing?.token ?? randomBytes(24).toString("base64url");

  await sql`DELETE FROM users WHERE created_at < now() - make_interval(days => ${RETENTION_DAYS})`;
  await sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`;

  await sql.begin(async (tx) => {
    const [{ id }] = await tx<{ id: string }[]>`
      INSERT INTO users (token_hash, alias, contact, is_adult)
      VALUES (${hashToken(token)}, ${alias}, ${contact}, ${isAdult})
      ON CONFLICT (token_hash) DO UPDATE
        SET alias = EXCLUDED.alias, contact = EXCLUDED.contact, is_adult = EXCLUDED.is_adult
      RETURNING id`;

    for (const [kind, p] of [["twin", twin], ["me", me]] as const) {
      const { city, ...rest } = p;
      const row = { user_id: id, kind, city_id: city?.id ?? null, ...rest };
      await tx`
        INSERT INTO profiles ${tx(row)}
        ON CONFLICT (user_id, kind) DO UPDATE SET ${tx(row, Object.keys(rest).concat("city_id") as (keyof typeof row)[])}`;
    }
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
  if (!user || user.id === otherId) return;
  await sql`
    INSERT INTO confirmations (from_user, to_user)
    VALUES (${user.id}, ${otherId}) ON CONFLICT DO NOTHING`;
  refresh();
}

export async function deleteMe() {
  const user = await currentUser();
  if (user) await sql`DELETE FROM users WHERE id = ${user.id}`;
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/");
}
