import { MONTHS, type Profile } from "./types";

export const RADIUS_KM = 100;

export type FieldResult = {
  key: string;
  label: string;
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
    out.push({ key: "song", label: "Shared song", weight: 10, ok, detail: b.song });
  }

  const pa = [a.artist_a, a.artist_b].filter(Boolean).map(norm);
  const pb = [b.artist_a, b.artist_b].filter(Boolean).map(norm);
  if (pa.length === 2 && pb.length === 2) {
    const overlap = pa.filter((x) => pb.includes(x)).length;
    // one of two matching is ambiguous (likely a typo), so it's skipped
    if (overlap !== 1) {
      out.push({
        key: "artists",
        label: "Artist hop",
        weight: 8,
        ok: overlap === 2,
        detail: `${b.artist_a} → ${b.artist_b}`,
      });
    }
  }

  if (a.genre && b.genre) {
    out.push({ key: "genre", label: "Top genre", weight: 4, ok: norm(a.genre) === norm(b.genre), detail: b.genre });
  }

  if (a.play_threshold != null && b.play_threshold != null) {
    out.push({
      key: "plays",
      label: "Play count",
      weight: 2,
      ok: a.play_threshold === b.play_threshold,
      detail: `${b.play_threshold}+ plays`,
    });
  }
  return out;
}

function compareProfile(card: Profile, self: Profile, distanceKm: number | null): Direction {
  const fields: FieldResult[] = [];

  if (card.age != null && self.age != null) {
    // Wrapped data is from earlier in the year, so allow a birthday in between
    fields.push({ key: "age", label: "Age", weight: 4, ok: Math.abs(card.age - self.age) <= 1, detail: String(self.age) });
  }
  if (card.star_sign && self.star_sign) {
    fields.push({ key: "sign", label: "Star sign", weight: 4, ok: card.star_sign === self.star_sign, detail: self.star_sign });
  }
  if (card.joined_year != null && self.joined_year != null) {
    fields.push({ key: "joined_year", label: "Joined year", weight: 3, ok: card.joined_year === self.joined_year, detail: String(self.joined_year) });
  }
  if (card.joined_month != null && self.joined_month != null) {
    fields.push({
      key: "joined_month",
      label: "Joined month",
      weight: 2,
      ok: card.joined_month === self.joined_month,
      detail: MONTHS[self.joined_month - 1],
    });
  }
  if (card.listens && self.listens) {
    fields.push({ key: "listens", label: "Listening time", weight: 1, ok: card.listens === self.listens, detail: self.listens });
  }

  return {
    inRadius: distanceKm != null && distanceKm <= RADIUS_KM,
    distanceKm,
    fields,
  };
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
