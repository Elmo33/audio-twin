import type { Profile } from "./types";

export const RADIUS_KM = 100;

export type FieldResult = {
  /** translated in the UI via dict.detail.fields[key] */
  key: string;
  weight: number;
  ok: boolean;
  detail?: string;
};

export type Direction = {
  inRadius: boolean;
  distanceKm: number | null;
  fields: FieldResult[];
};

export type MatchResult = {
  connection: FieldResult[];
  /** my twin card vs their self-report */
  mineToThem: Direction;
  /** their twin card vs my self-report */
  theirsToMe: Direction;
  ratio: number;
  compared: number;
  matched: number;
  mutual: boolean;
};

export const norm = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, "")
    .replace(/\b(feat|ft|featuring)\b.*$/, "")
    .replace(/[^a-z0-9\u0400-\u04ff\u3040-\u30ff\u4e00-\u9fff]+/g, "")
    .trim();

function compareConnection(a: Profile, b: Profile): FieldResult[] {
  const out: FieldResult[] = [];

  if (a.song && b.song) {
    const ok =
      norm(a.song) === norm(b.song) &&
      (!a.song_artist || !b.song_artist || norm(a.song_artist) === norm(b.song_artist));
    out.push({ key: "song", weight: 10, ok, detail: b.song });
  }

  const pa = [a.artist_a, a.artist_b].filter(Boolean).map(norm);
  const pb = [b.artist_a, b.artist_b].filter(Boolean).map(norm);
  if (pa.length === 2 && pb.length === 2) {
    const overlap = pa.filter((x) => pb.includes(x)).length;
    // one of two matching is ambiguous (likely a typo), so it's skipped
    if (overlap !== 1) {
      out.push({
        key: "artists",
        weight: 8,
        ok: overlap === 2,
        detail: `${b.artist_a} → ${b.artist_b}`,
      });
    }
  }

  if (a.shared_artists != null && b.shared_artists != null) {
    out.push({
      key: "shared_artists",
      weight: 6,
      ok: a.shared_artists === b.shared_artists,
      detail: String(b.shared_artists),
    });
  }

  if (a.listening_age && b.listening_age) {
    out.push({ key: "listening_age", weight: 2, ok: a.listening_age === b.listening_age, detail: b.listening_age });
  }

  if (a.genre && b.genre) {
    out.push({ key: "genre", weight: 4, ok: norm(a.genre) === norm(b.genre), detail: b.genre });
  }

  if (a.play_threshold != null && b.play_threshold != null) {
    out.push({
      key: "plays",
      weight: 2,
      ok: a.play_threshold === b.play_threshold,
      detail: String(b.play_threshold),
    });
  }
  return out;
}

function compareProfile(card: Profile, self: Profile, distanceKm: number | null): Direction {
  const fields: FieldResult[] = [];

  if (card.age != null && self.age != null) {
    // Wrapped data is from earlier in the year, so allow a birthday in between
    fields.push({ key: "age", weight: 4, ok: Math.abs(card.age - self.age) <= 1, detail: String(self.age) });
  }
  if (card.star_sign && self.star_sign) {
    fields.push({ key: "sign", weight: 4, ok: card.star_sign === self.star_sign, detail: self.star_sign });
  }
  if (card.joined_year != null && self.joined_year != null) {
    fields.push({ key: "joined_year", weight: 3, ok: card.joined_year === self.joined_year, detail: String(self.joined_year) });
  }
  if (card.joined_month != null && self.joined_month != null) {
    fields.push({
      key: "joined_month",
      weight: 2,
      ok: card.joined_month === self.joined_month,
      detail: String(self.joined_month),
    });
  }
  if (card.listens && self.listens) {
    fields.push({ key: "listens", weight: 1, ok: card.listens === self.listens, detail: self.listens });
  }

  return {
    inRadius: distanceKm != null && distanceKm <= RADIUS_KM,
    distanceKm,
    fields,
  };
}

/** A perfect match needs at least this many connection-screen fields compared, all agreeing. */
export const PERFECT_MIN_CONNECTION = 3;

/**
 * Whether a match is "perfect", the bar for the home page counter and its backfill. On top of `mutual`
 * (every compared field agrees, and both locations are in range):
 * - both top artists must be compared and match. `mutual` alone isn't enough: when exactly one of the
 *   two artists matches, scoring skips the field as a likely typo, which is fine for ranking but not
 *   for calling a match perfect.
 * - at least PERFECT_MIN_CONNECTION connection-screen fields (artists plus two more of song, genre,
 *   play count, shared artists, listening age) must be compared. That screen is identical on both
 *   cards, so it's the evidence that can't be guessed. Personal fields (age, sign, join date,
 *   listening time) are already guaranteed by the form: each direction compares at least two.
 * Numbers need no extra rule: play counts and shared-artist counts are compared exactly. Age keeps
 * its one-year slack, since Wrapped data predates people's birthdays.
 */
export function isPerfect(r: MatchResult): boolean {
  const artists = r.connection.find((f) => f.key === "artists");
  return r.mutual && artists?.ok === true && r.connection.length >= PERFECT_MIN_CONNECTION;
}

export function scoreMatch(
  myTwin: Profile,
  myMe: Profile,
  theirTwin: Profile,
  theirMe: Profile,
  distMineToThem: number | null,
  distTheirsToMe: number | null,
): MatchResult {
  const connection = compareConnection(myTwin, theirTwin);
  const mineToThem = compareProfile(myTwin, theirMe, distMineToThem);
  const theirsToMe = compareProfile(theirTwin, myMe, distTheirsToMe);

  const all = [...connection, ...mineToThem.fields, ...theirsToMe.fields];
  const max = all.reduce((s, f) => s + f.weight, 0);
  const got = all.reduce((s, f) => s + (f.ok ? f.weight : -f.weight), 0);

  const clean = (d: Direction) => d.inRadius && d.fields.every((f) => f.ok);
  const mutual = clean(mineToThem) && clean(theirsToMe) && connection.every((f) => f.ok);

  return {
    connection,
    mineToThem,
    theirsToMe,
    ratio: max ? got / max : 0,
    compared: all.length,
    matched: all.filter((f) => f.ok).length,
    mutual,
  };
}
