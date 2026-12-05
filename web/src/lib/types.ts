export const STAR_SIGNS = [
  "Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo",
  "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces",
] as const;

export const LISTEN_TIMES = [
  "Early morning", "Morning", "Afternoon", "Early evening", "Evening", "Late night",
] as const;

export const LISTENING_AGES = ["10s", "20s", "30s", "40s", "50s", "60s", "70s", "80s", "90s"] as const;

/** Canonical stored values. Labels are translated in the UI; these never change with language. */
export type StarSign = (typeof STAR_SIGNS)[number];
export type ListenTime = (typeof LISTEN_TIMES)[number];

export type City = { id: number; name: string; country: string; region?: string | null };

export type Profile = {
  city: City | null;
  age: number | null;
  star_sign: string | null;
  listens: string | null;
  joined_month: number | null;
  joined_year: number | null;
  artist_a: string | null;
  artist_b: string | null;
  genre: string | null;
  song: string | null;
  song_artist: string | null;
  play_threshold: number | null;
  shared_artists: number | null;
  /** "And you share 13 top songs" */
  shared_songs: number | null;
  listening_age: string | null;
  gifted_song: string | null;
  gifted_artist: string | null;
  gifted_plays: number | null;
};

export const emptyProfile = (): Profile => ({
  city: null, age: null, star_sign: null, listens: null,
  joined_month: null, joined_year: null,
  artist_a: null, artist_b: null, genre: null,
  song: null, song_artist: null, play_threshold: null,
  shared_artists: null, shared_songs: null, listening_age: null,
  gifted_song: null, gifted_artist: null, gifted_plays: null,
});

export type Submission = {
  twin: Profile;
  me: Profile;
  alias: string;
  contact: string | null;
  isAdult: boolean;
  /** 18+ and agreed to the terms */
  consent: boolean;
  /** The visit's `?ref=` campaign, for a new card. Re-validated on the server. */
  campaign?: string | null;
  /** Random per new card, reused on retries so a save whose response was lost isn't duplicated */
  submitKey?: string | null;
  /**
   * Where to send match emails. A string turns them on (or changes the address), null turns them off,
   * and leaving it out (an older form) changes nothing.
   */
  notifyEmail?: string | null;
  /** The privacy policy version the form showed (lib/policy.ts). Only for a new card; missing means 1. */
  policy?: number;
  /** Audio Twin news emails, to the match-email address. v2 cards only; leaving it out changes nothing. */
  news?: boolean;
};
