import { LISTENING_AGES, LISTEN_TIMES, STAR_SIGNS, type Profile } from "./types";

/** Twin card fields the server rejects when blank. */
export const TWIN_REQUIRED = [
  "city", "age", "star_sign", "listens", "joined_month", "joined_year",
  "artist_a", "artist_b",
] as const satisfies readonly (keyof Profile)[];

/** "About you" fields: city is required, plus at least ME_MIN of these. */
export const ME_COUNTED = ["age", "star_sign", "listens", "joined_year"] as const satisfies readonly (keyof Profile)[];
export const ME_MIN = 2;

export type SubmitError =
  | { error: "twin_missing"; fields: (typeof TWIN_REQUIRED)[number][] }
  | { error: "me_min" }
  | { error: "rate_limited" }
  | { error: "edit_limited" }
  | { error: "consent" }
  | { error: "too_young" }
  | { error: "twin_too_young" };

/** The card was saved, but match emails weren't turned on: its network hit NOTIFY_OPTIN_LIMIT today. */
export type SubmitNotice = { notice: "notify_limited" };

/**
 * Spotify only gives an Audio Twin to listeners 18 or older, so both people on a real card are 18+
 * ("To be eligible for an Audio Twin, you need to be 18 or older", Spotify newsroom, 2 Dec 2026).
 * Spotify goes by the birthday on the account, which is what the card shows.
 */
export const MIN_AGE = 18;

/** A blank age is fine; a filled-in one has to be MIN_AGE or more. */
export const ageOk = (age: number | null | undefined) => age == null || age >= MIN_AGE;

/** The random key a new card's save carries across retries (see submit.ts). */
export const SUBMIT_KEY = /^[A-Za-z0-9_-]{16,64}$/;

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

export { str as cleanString };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** An email address for match emails, or null if it doesn't look like one. Shared by the form and the server. */
export function cleanEmail(v: unknown): string | null {
  const e = str(v, 254);
  return e && EMAIL.test(e) ? e : null;
}

/** Only canonical values survive; translated labels (e.g. "Escorpio") are dropped. */
export function cleanProfile(p: Partial<Profile> | undefined): Profile {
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
    shared_artists: int(p?.shared_artists, 1, 100),
    shared_songs: int(p?.shared_songs, 1, 100),
    listening_age: oneOf(p?.listening_age, LISTENING_AGES),
    gifted_song: str(p?.gifted_song),
    gifted_artist: str(p?.gifted_artist),
    gifted_plays: int(p?.gifted_plays, 1, 100000),
  };
}

export const meFilledCount = (me: Profile) => ME_COUNTED.filter((k) => me[k] != null).length;

export function validateProfiles(twin: Profile, me: Profile): SubmitError | null {
  const fields = TWIN_REQUIRED.filter((k) => twin[k] == null);
  if (fields.length) return { error: "twin_missing", fields };
  if (!ageOk(twin.age)) return { error: "twin_too_young" };
  if (!me.city || meFilledCount(me) < ME_MIN) return { error: "me_min" };
  return null;
}
