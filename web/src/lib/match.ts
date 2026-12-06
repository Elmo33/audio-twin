import type { Profile } from "./types";

export const RADIUS_KM = 100;

/**
 * How many fields that can count against a pair (age, star sign, joined year or month) a card must
 * compare, all agreeing, to describe someone. With one, a matching star sign and a city would do: about
 * 3% of people fill in only one, and 77% of cards had such a stranger nearby.
 */
export const MIN_FIT_FIELDS = 2;

/**
 * Connection fields that show shared taste. A twin match needs at least one of them to agree: age,
 * star sign and a city alone fit thousands of people in a big city. In cities over 3 million, a card
 * had 3 such lookalikes on average (up to 23); with one of these required, 0.2 (at most 2). Genre
 * alone can't be the rule: 58% of cards don't show one.
 */
export const MUSIC_FIELDS = ["genre", "song", "artists", "shared_artists", "shared_songs"];

/**
 * The music fields that show the two people's own taste overlaps, for audio cousins. The top-artist
 * and top-song counts aren't here: "8 of your top artists are the same" is how much a person shares
 * with their own twin, so two cards showing the same number say nothing about each other's taste.
 * (For twins they do count: both sides of a real pair see the same number.) Dec 2026: 45% of cousin
 * pairs shared only that number, against 49% sharing a genre, an artist or the song.
 */
export const TASTE_FIELDS = ["genre", "song", "artists"];

/**
 * Possible twins from this score up are listed openly; below it they sit behind the "weaker matches"
 * toggle. (Audio cousins are offered on shared taste instead: see `taste` and the match page.)
 */
export const COUSIN_MIN_RATIO = 0.5;

/**
 * How much compared weight a pair needs before its score can reach 100%. Below it, the score is scaled
 * down: three fields agreeing out of three (age, star sign, genre: weight 14) is a promising start, not
 * proof, and showed as 100% on many matches. 24 is about age, star sign and joined year plus the song,
 * or plus genre and the shared-artist count. A fully filled pair (up to ~37 before bonuses) clears it
 * easily, so a well-evidenced twin still reads 100%.
 * Blanks still never count against a pair: they don't lower `ratio` or decide twin status; only the
 * shown score holds back until there's enough to compare.
 */
export const FULL_EVIDENCE = 24;

export type FieldResult = {
  /** translated in the UI via dict.detail.fields[key] */
  key: string;
  weight: number;
  ok: boolean;
  detail?: string;
  /**
   * Only adds when it agrees: a mismatch neither lowers the score nor blocks a strong match. For fields
   * that real twins often don't share, because Spotify's twins are mostly one-way (the artist hop, play
   * counts) or because people can't know them for sure (when they usually listen).
   */
  bonus?: boolean;
};

export type Direction = {
  inRadius: boolean;
  distanceKm: number | null;
  fields: FieldResult[];
  /**
   * This card describes the other person: they live in range, at least MIN_FIT_FIELDS fields that can
   * count against them were compared, and every such field agrees.
   */
  fits: boolean;
};

/** Which card describes the other person: mine, theirs, or both (each is on the other's card). */
export type Way = "mine" | "theirs" | "both";

export type MatchResult = {
  connection: FieldResult[];
  /** my twin card vs their self-report */
  mineToThem: Direction;
  /** their twin card vs my self-report */
  theirsToMe: Direction;
  /** the cards that fit, or null when neither does */
  way: Way | null;
  /** the directions that went into the score: both when both fit, else the better one */
  used: ("mine" | "theirs")[];
  /** share of the compared weight that agrees (minus what disagrees): how right the cards are */
  ratio: number;
  /**
   * The score people see, ranked and gated on: `ratio`, held back when little was compared (see
   * FULL_EVIDENCE), so two or three agreeing fields don't read as a 100% match.
   */
  score: number;
  /** fields that went into the score: a bonus field that disagrees and an unused direction aren't counted */
  compared: number;
  matched: number;
  /**
   * A twin match (shown to people as "Twin"): a card describes the other person, nothing that counts
   * on the connection screen disagrees, at least one music field (MUSIC_FIELDS) agrees, and the two
   * live in different countries (Spotify never pairs people in the same country).
   */
  strong: boolean;
  /** at least one music field (MUSIC_FIELDS) agrees */
  music: boolean;
  /** the two cards share a genre, an artist or the song (TASTE_FIELDS): what audio cousins need */
  taste: boolean;
  /**
   * A perfect twin: a twin match where each card describes the other, both ways. Spotify's twins are
   * usually one-way, so this is rare (fewer than 1 in 100 confirmed twins) and pointed out.
   */
  perfect: boolean;
};

export const norm = (s: string | null | undefined) => {
  const raw = s ?? "";
  const out = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, "")
    .replace(/\b(feat|ft|featuring)\b.*$/, "")
    // keep letters in every script (Hangul, Greek, Arabic, ...), plus marks that scripts like Hindi need
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
  // titles that are all emoji, punctuation or brackets ("\ud83d\udd25\ud83d\udd25", "!!!", "(Intro)") would all become ""
  // and match each other, so compare those by their text instead
  return out || raw.toLowerCase().replace(/\s+/g, "");
};

/**
 * Card against card. Spotify's twins are mostly one-way (your twin's twin is usually someone else), so the two
 * cards often show different things. Of the ~3,700 "that's my twin" answers on the site, 85% had no
 * artist in common, so the artist hop and play count only add when they agree. The song, genre and
 * shared-artist count still agree far more often than chance and keep their penalty.
 */
function compareConnection(a: Profile, b: Profile): FieldResult[] {
  const out: FieldResult[] = [];

  if (a.song && b.song) {
    const ok =
      norm(a.song) === norm(b.song) &&
      (!a.song_artist || !b.song_artist || norm(a.song_artist) === norm(b.song_artist));
    out.push({ key: "song", weight: 10, ok, detail: b.song });
  }

  const pa = [a.artist_a, a.artist_b].filter(Boolean).map(norm);
  const pb = [b.artist_a, b.artist_b].filter((x): x is string => !!x);
  if (pa.length === 2 && pb.length === 2) {
    // a card naming one artist twice shares at most that one
    const shared = [...new Map(pb.map((x) => [norm(x), x])).entries()].filter(([k]) => pa.includes(k)).map(([, x]) => x);
    // only the shared names are shown: values are revealed when they match, never the other one
    if (shared.length === 2) out.push({ key: "artists", weight: 8, ok: true, bonus: true, detail: `${pb[0]} → ${pb[1]}` });
    else if (shared.length === 1) out.push({ key: "artists", weight: 4, ok: true, bonus: true, detail: shared[0] });
    else out.push({ key: "artists", weight: 8, ok: false, bonus: true });
  }

  if (a.shared_artists != null && b.shared_artists != null) {
    out.push({
      key: "shared_artists",
      weight: 6,
      ok: a.shared_artists === b.shared_artists,
      detail: String(b.shared_artists),
    });
  }

  // "And you share 13 top songs": the same kind of count as the shared artists, shown on fewer cards
  if (a.shared_songs != null && b.shared_songs != null) {
    out.push({ key: "shared_songs", weight: 6, ok: a.shared_songs === b.shared_songs, detail: String(b.shared_songs) });
  }

  if (a.listening_age && b.listening_age) {
    out.push({ key: "listening_age", weight: 2, ok: a.listening_age === b.listening_age, detail: b.listening_age });
  }

  if (a.genre && b.genre) {
    // agrees on 58% of confirmed twins against 5% of random pairs, about as telling as the shared-artist count
    out.push({ key: "genre", weight: 6, ok: norm(a.genre) === norm(b.genre), detail: b.genre });
  }

  if (a.play_threshold != null && b.play_threshold != null) {
    out.push({
      key: "plays",
      weight: 2,
      ok: a.play_threshold === b.play_threshold,
      bonus: true,
      detail: String(b.play_threshold),
    });
  }
  return out;
}

/** A card against what the other person says about themselves. */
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
    // Spotify never tells you when you usually listen, so people guess: only adds when it agrees
    fields.push({ key: "listens", weight: 1, ok: card.listens === self.listens, bonus: true, detail: self.listens });
  }

  const inRadius = distanceKm != null && distanceKm <= RADIUS_KM;
  const strict = fields.filter((f) => !f.bonus);
  return {
    inRadius,
    distanceKm,
    fields,
    fits: inRadius && strict.length >= MIN_FIT_FIELDS && strict.every((f) => f.ok),
  };
}

/** Whether a field goes into the score: a bonus field only when it agrees. */
export const counts = (f: FieldResult) => f.ok || !f.bonus;

function tally(fields: FieldResult[]) {
  let max = 0;
  let got = 0;
  for (const f of fields.filter(counts)) {
    max += f.weight;
    got += f.ok ? f.weight : -f.weight;
  }
  return { max, got, ratio: max ? got / max : 0, score: max ? got / Math.max(max, FULL_EVIDENCE) : 0 };
}

/**
 * Whether a pair counts as twins for the home page counter ("twin pairs found") and its backfill: the
 * same as `strong`. A card describes the other person (in range, at least MIN_FIT_FIELDS fields that
 * can count against them compared, all agreeing), something musical agrees (MUSIC_FIELDS), and nothing
 * that counts on the connection screen disagrees. It needn't be both cards: Spotify's twins are
 * mostly one-way, so most real twins are on only one of the two. It is judged only on what both people filled
 * in: a blank field is skipped and never counts against the pair. Age keeps its one-year slack, since
 * Wrapped data predates people's birthdays.
 * (The name and the perfect_pair_* analytics events predate knowing twins are mostly one-way. What people see as a
 * "perfect twin" is `MatchResult.perfect`: a twin match both ways.)
 */
export function isPerfect(r: MatchResult): boolean {
  return r.strong;
}

/**
 * One dot on the results: the field agrees, disagrees (and counts against the pair), or there's nothing
 * to compare (blank on a card, or a bonus field that doesn't agree and so doesn't count).
 */
export type Dot = "ok" | "bad" | "none";

/**
 * The things a card can match about the other person, then the music the two cards share. Spotify's
 * connection screen shows the artist hop and only two of the other music clues, and people leave
 * fields blank, so pairs differ in how many things can be compared. That's why the dots have no maximum: only what was compared
 * gets a dot.
 */
export const ABOUT_DOTS = ["loc", "age", "sign", "joined_year", "joined_month", "listens"] as const;
export const MUSIC_DOTS = ["song", "genre", "shared_artists", "shared_songs", "artists", "listening_age", "plays"] as const;

export type MatchDots = {
  /** only what was compared: agrees first, then disagrees. Blanks get no dot. */
  about: Exclude<Dot, "none">[];
  music: Exclude<Dot, "none">[];
  ok: number;
  bad: number;
};

const DOT_ORDER: Record<Dot, number> = { ok: 0, bad: 1, none: 2 };
const dotOf = (f: FieldResult | undefined): Dot => (!f || !counts(f) ? "none" : f.ok ? "ok" : "bad");
const compared = (dots: Dot[]) =>
  dots.filter((d): d is Exclude<Dot, "none"> => d !== "none").sort((a, b) => DOT_ORDER[a] - DOT_ORDER[b]);

/**
 * The dots shown instead of a percentage: a green dot for each thing that agrees and a red one for each
 * that doesn't. Nothing is shown for what couldn't be compared, so a match on three fields shows three
 * green dots, not a high score.
 * Built from the cards that went into the score (`used`). When both do, a field misses if either card
 * misses it. `score` still ranks the list and gates the weaker matches; it's just not shown.
 */
export function matchDots(r: MatchResult): MatchDots {
  const dirs = r.used.map((u) => (u === "mine" ? r.mineToThem : r.theirsToMe));
  const about = ABOUT_DOTS.map((key): Dot => {
    const each = dirs.map((d) =>
      key === "loc" ? (d.distanceKm == null ? "none" : d.inRadius ? "ok" : "bad") : dotOf(d.fields.find((f) => f.key === key)),
    );
    return each.includes("bad") ? "bad" : each.includes("ok") ? "ok" : "none";
  });
  const music = MUSIC_DOTS.map((key) => dotOf(r.connection.find((f) => f.key === key)));
  const all = [...about, ...music];
  return {
    about: compared(about),
    music: compared(music),
    ok: all.filter((d) => d === "ok").length,
    bad: all.filter((d) => d === "bad").length,
  };
}

/** Fields in the order their dots fill: agrees, then disagrees, then the ones that don't count. */
export const byDot = (fields: FieldResult[]) =>
  [...fields].sort((a, b) => DOT_ORDER[dotOf(a)] - DOT_ORDER[dotOf(b)]);

/**
 * Whether a wrong birthday on someone's Spotify account could be all that stands between them and a
 * strong match: a card that counts is in range, its only misses are age and/or star sign (Spotify
 * takes both from the account's birthday), something else on it agrees, something musical agrees, and
 * nothing that counts on the connection screen disagrees. Anything looser would show the hint on nearly
 * every weak match.
 */
export function birthdayOff(r: MatchResult): boolean {
  if (r.strong || !r.music || !r.connection.every((f) => f.ok || f.bonus)) return false;
  return r.used.some((u) => {
    const d = u === "mine" ? r.mineToThem : r.theirsToMe;
    const strict = d.fields.filter((f) => !f.bonus);
    const misses = strict.filter((f) => !f.ok);
    return (
      d.inRadius &&
      misses.length > 0 &&
      misses.every((f) => f.key === "age" || f.key === "sign") &&
      strict.some((f) => f.ok)
    );
  });
}

/**
 * Two cards saved this close together were made together (one person filling in both sides, friends
 * testing, or twins who found each other elsewhere and signed up side by side), not found by the
 * site. They still see each other, but public counts leave them out. On 6 Dec 2026, 6 of the 8
 * pairs matching on all 9 clues were saved 3 to 36 minutes apart; two strangers would land within an
 * hour less than 1 time in 10, even at the launch peak.
 */
export const MADE_TOGETHER_SEC = 3_600;

/** Both people say where they live, and it's the same country. Unknown counts as different. */
export const sameCountryOf = (a: Profile, b: Profile) =>
  !!a.city?.country && !!b.city?.country && a.city.country === b.city.country;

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

  const way: Way | null =
    mineToThem.fits && theirsToMe.fits ? "both" : mineToThem.fits ? "mine" : theirsToMe.fits ? "theirs" : null;

  // A card that doesn't describe the other person is about someone else, so it can't count against
  // them. When both fit, both count; otherwise only the better of the two: one that fits, else one
  // in range, else the higher score. Ties go to my card.
  let used: ("mine" | "theirs")[];
  if (way === "both") used = ["mine", "theirs"];
  else {
    const rank = (d: Direction) => [Number(d.fits), Number(d.inRadius), tally(d.fields).ratio];
    const [m, t] = [rank(mineToThem), rank(theirsToMe)];
    const theirsBetter = t[0] - m[0] || t[1] - m[1] || t[2] - m[2];
    used = [theirsBetter > 0 ? "theirs" : "mine"];
  }

  const all = [
    ...connection,
    ...(used.includes("mine") ? mineToThem.fields : []),
    ...(used.includes("theirs") ? theirsToMe.fields : []),
  ];
  const counted = all.filter(counts);
  const total = tally(all);
  const music = connection.some((f) => f.ok && MUSIC_FIELDS.includes(f.key));
  const taste = connection.some((f) => f.ok && TASTE_FIELDS.includes(f.key));
  // Spotify only pairs people in different countries, so two people living in the same country can't
  // be each other's twins, whatever their cards say. They can still be audio cousins.
  const sameCountry = sameCountryOf(myMe, theirMe);
  const strong = way !== null && music && !sameCountry && connection.every((f) => f.ok || f.bonus);

  return {
    connection,
    mineToThem,
    theirsToMe,
    way,
    used,
    ratio: total.ratio,
    score: total.score,
    compared: counted.length,
    matched: counted.filter((f) => f.ok).length,
    strong,
    music,
    taste,
    perfect: strong && way === "both",
  };
}
