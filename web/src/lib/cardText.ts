import { LISTENING_AGES, LISTEN_TIMES, STAR_SIGNS, type City, type Profile } from "./types";

export type CardScreen = "profile" | "connection" | "library";

/** What the OCR text of one Wrapped 2026 Audio Twin screen yields. Unread fields are left out. */
export type CardRead = {
  screen: CardScreen | null;
  /** "Montpellier, France" split into parts, to look up in the city table */
  city: { name: string; country: string | null } | null;
  fields: Partial<Omit<Profile, "city">>;
};

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

// Longest first, so "Early evening" wins over "Evening".
const LISTENS_BY_LENGTH = [...LISTEN_TIMES].sort((a, b) => b.length - a.length);

/**
 * One OCR line and the median height of its x-height letters (a, e, o…), a stand-in for font size,
 * plus Tesseract's confidence (0–100) and the line's top and bottom when they're known.
 */
export type OcrLine = { text: string; size: number | null; conf?: number; top?: number; bottom?: number };

/** The slice of Tesseract's `blocks` output that `ocrLines` reads. */
export type OcrBlock = {
  paragraphs: { lines: { text: string; confidence?: number; bbox?: { y0: number; y1: number }; words: { symbols: { text: string; bbox: { y0: number; y1: number } }[] }[] }[] }[];
};

const X_HEIGHT = /^[acemnorsuvwxz]$/;

export function ocrLines(blocks: OcrBlock[] | null | undefined): OcrLine[] {
  return (blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) =>
      p.lines.map((l) => {
        const hs = l.words
          .flatMap((w) => w.symbols)
          .filter((s) => X_HEIGHT.test(s.text))
          .map((s) => s.bbox.y1 - s.bbox.y0)
          .sort((a, b) => a - b);
        return {
          text: l.text.trim(),
          size: hs.length ? hs[hs.length >> 1] : null,
          conf: l.confidence,
          top: l.bbox?.y0,
          bottom: l.bbox?.y1,
        };
      }),
    ),
  );
}

// On narrow screens a two-column value wraps and OCR interleaves the columns:
// "Early September" / "morning 2011". Allow up to two foreign words inside a value.
const gapped = (phrase: string) => phrase.toLowerCase().split(" ").join(" (?:\\S+ ){0,2}");

// The profile heading: "Your audio twin is close to" in the story, "My Audio Twin / Located close to:"
// on the image "Share this story" makes. Not just "close to", so a now-playing "Close to Me" isn't
// taken for it; "is" is optional because OCR can merge it into "twins".
const HEADING = /twin\s*i?s\s*close\s*to|located\s*close\s*to/i;

// "How you're connected" in the story, "How We're Connected" on the shared image.
const CONNECTED = /how (?:you|we)'?re connected/i;

/** The line where the heading's "close to" is; the heading can wrap onto two lines. */
const headingAt = (lines: string[]) =>
  lines.findIndex((l, i) => HEADING.test(l) || (i > 0 && /close\s*to/i.test(l) && HEADING.test(`${lines[i - 1]} ${l}`)));
// Spotify launched in 2008; the year select and cleanProfile take 2008 to this year.
const FIRST_YEAR = 2008;

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const count = (s: string) => Number(s.replace(/[,.\s]/g, ""));

/**
 * Parses Tesseract output of an English Wrapped 2026 Audio Twin screenshot: the profile screen
 * ("Your audio twin is close to"), "How you're connected", or "From your twin's library".
 * `sized` (from `ocrLines`) lets the library screen tell a wrapped song title from its artists.
 */
export function parseCardText(text: string, sized?: OcrLine[]): CardRead {
  const lines = text
    .replace(/[‘’`]/g, "'")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const flat = lines.join(" ");

  const heading = headingAt(lines);
  if (heading >= 0) return { screen: "profile", ...parseProfile(lines.slice(heading)) };
  if (/(?:hop|jump) from/i.test(flat) || CONNECTED.test(flat)) return { screen: "connection", city: null, fields: parseConnection(flat) };
  if (/twin'?s library|played it \d/i.test(flat)) {
    return { screen: "library", city: null, fields: parseLibrary(lines, sized) };
  }
  return { screen: null, city: null, fields: {} };
}

/**
 * The card is two columns, so OCR puts label pairs on one line ("Age Star sign") and their values
 * on the next ("33 Gemini"). Values are found by vocabulary or by position under their label.
 * `lines` starts at the heading, so the status bar and the now-playing bar above it are left out.
 */
function parseProfile(lines: string[]): Omit<CardRead, "screen"> {
  // Values are read from the first label down, so a city named like a sign or a month isn't taken.
  const labels = lines.findIndex((l) => /\bage\b|star\s*sign|usually|joined/i.test(l));
  const values = labels > 0 ? lines.slice(labels) : lines;
  const flat = ` ${words(values.join(" ").replace(/^.*?close\s*to/i, ""))} `;
  const fields: CardRead["fields"] = {};

  // The first sign on the card, not the first in zodiac order.
  const signAt = (s: string) => flat.indexOf(` ${s.toLowerCase()} `);
  const sign = STAR_SIGNS.filter((s) => signAt(s) >= 0).sort((a, b) => signAt(a) - signAt(b))[0];
  if (sign) fields.star_sign = sign;
  const listens = LISTENS_BY_LENGTH.find((s) => new RegExp(` ${gapped(s)} `).test(flat));
  if (listens) fields.listens = listens;
  const joined = flat.match(new RegExp(` (${MONTHS.join("|")}) (?:\\S+ ){0,2}(\\d{4}) `));
  if (joined) {
    fields.joined_month = MONTHS.indexOf(joined[1]) + 1;
    // A misread year is left for the user to pick rather than set to one the form can't show.
    const year = Number(joined[2]);
    if (year >= FIRST_YEAR && year <= new Date().getFullYear()) fields.joined_year = year;
  }
  const age = findAge(lines);
  if (age != null) fields.age = age;

  return { city: findCity(lines), fields };
}

function findAge(lines: string[]): number | null {
  const label = lines.findIndex((l) => /\bage\b/i.test(l));
  if (label < 0) return null;
  for (const line of lines.slice(label, label + 3)) {
    const hit = line.replace(/\bage\b/gi, "").match(/(?<!\d)(\d{2,3})(?!\d)/);
    if (hit) {
      const age = Number(hit[1]);
      if (age >= 10 && age <= 100) return age;
    }
  }
  return null;
}

/** `lines` starts at the heading's "close to"; the name can wrap and ends where the "Age" label starts. */
function findCity(lines: string[]): CardRead["city"] {
  const parts = [lines[0].replace(/^.*close\s*to\s*:?/i, "").trim()];
  for (const line of lines.slice(1, 3)) {
    if (/\bage\b/i.test(line)) break;
    parts.push(line);
  }
  const raw = parts
    .join(" ")
    .replace(/[;:]/g, ",")
    .replace(/[^\p{L}\p{M}\s,.'-]/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.]+/, "")
    .trim();
  if (!raw) return null;
  const comma = raw.lastIndexOf(",");
  const name = (comma < 0 ? raw : raw.slice(0, comma)).trim();
  const country = comma < 0 ? null : raw.slice(comma + 1).trim() || null;
  return name.length >= 2 ? { name, country } : null;
}

/**
 * The connection screen is one sentence built from parts, e.g. "You two hop from Moriarty to Miracle
 * Musical without missing a beat. Your listening ages are both in the 30s. And you share French
 * Indie Pop as a top genre." After the artist hop it names exactly two of: listening age, top genre,
 * top artists in common, top songs in common, a song you both played. The phrasings are from real
 * screenshots, in both the story ("You two hop from…") and the shared image ("We both jump from…").
 */
function parseConnection(text: string): CardRead["fields"] {
  // The now-playing bar sits above the heading: start below it, so a song like "Share the Land"
  // can't open the genre match.
  const heading = text.search(CONNECTED);
  const flat = heading >= 0 ? text.slice(heading) : text;
  const fields: CardRead["fields"] = {};
  // "You two hop from" in the story, "We both jump from" on the shared image. Ends at "without
  // missing a beat", else at a sentence end: a period inside a name ("Mr. Oizo") isn't one when
  // "without" follows.
  const hop =
    flat.match(/(?:hop|jump) from (.+?) to (.{1,80}?) without\b/i) ??
    flat.match(/(?:[Hh]op|[Jj]ump) from (.+?) to (.+?)[.!](?=\s+[A-Z]|\s*$)/);
  if (hop) {
    fields.artist_a = hop[1].trim();
    fields.artist_b = hop[2].trim();
  }
  const age = flat.match(/both in (?:the|their) (\d0s)\b/i)?.[1];
  if (age && (LISTENING_AGES as readonly string[]).includes(age)) fields.listening_age = age;
  // "You share Dance Pop as a top genre" / "We both have Trap Soul as a top genre". No period inside,
  // so "share 13 top songs. … as a top genre" can't run across two sentences.
  const genre = flat.match(/(?:share|both have) ([^.!]+?) as (?:a|your|our) top genre/i)?.[1];
  if (genre) fields.genre = genre.trim();
  // "You each played S by X more than N times", or exactly "… N times" on some cards. Split at the
  // last " by ", so a title like "Stand by Me" stays whole.
  const song = flat.match(/played (.+) by (.+?) (?:more than |over )?([\d,]+) times/i);
  if (song) {
    fields.song = song[1].trim();
    fields.song_artist = song[2].trim();
    fields.play_threshold = count(song[3]);
  }
  // "5 of your top artists are the same", "18 of our top artists …", "you overlap with 12 top
  // artists", "We overlap with 25 of the same top artists". The same shapes for top songs.
  const shared = (what: string) =>
    flat.match(new RegExp(`(\\d+) of (?:your|our|the same) top ${what}|overlap with (\\d+) (?:of the same )?top ${what}|share (\\d+) (?:of the same )?top ${what}`, "i"));
  const artists = shared("artists");
  if (artists) fields.shared_artists = Number(artists[1] ?? artists[2] ?? artists[3]);
  const songs = shared("songs");
  if (songs) fields.shared_songs = Number(songs[1] ?? songs[2] ?? songs[3]);
  return fields;
}

/**
 * The song title and its artists sit between the "From your twin's library" heading and "They've
 * played it N times", and either can wrap. With line sizes, the title is the run of big lines and the
 * artists are the smaller ones under it. Without them, it falls back to the two lines above.
 */
function parseLibrary(lines: string[], sized?: OcrLine[]): CardRead["fields"] {
  const at = lines.findIndex((l) => /played it [\d,]+/i.test(l));
  if (at < 0) return {};
  const fields: CardRead["fields"] = { gifted_plays: count(lines[at].match(/played it ([\d,]+)/i)![1]) };
  const song = (sized && splitBySize(sized)) ?? lastTwo(lines.slice(0, at));
  if (song) {
    fields.gifted_song = song.title;
    fields.gifted_artist = song.artist;
  }
  return fields;
}

function lastTwo(above: string[]) {
  const [title, artist] = above.slice(-2);
  return title && artist && !/library/i.test(title) ? { title, artist } : null;
}

// Real card text reads at 85–96; album-art texture read as letters stays under 50.
const MIN_LINE_CONF = 60;

function splitBySize(sized: OcrLine[]) {
  const head = sized.findIndex((l) => /library/i.test(l.text));
  const plays = sized.findIndex((l) => /played it [\d,]+/i.test(l.text));
  if (head < 0 || plays <= head + 1) return null;
  // The album cover sits between the heading and the title, and Tesseract reads its picture as
  // low-confidence junk ("a i ’") and its printed text ("CAMP") as big lines, so junk is dropped and
  // a wrapped title only takes lines that sit right on top of each other.
  type Sized = OcrLine & { size: number };
  const between = sized
    .slice(head + 1, plays)
    .filter((l): l is Sized => l.size != null && (l.conf == null || l.conf >= MIN_LINE_CONF));
  const max = Math.max(...between.map((l) => l.size));
  const big = (l: Sized) => l.size >= max * 0.8;
  const lastBig = between.findLastIndex(big);
  if (lastBig < 0 || lastBig === between.length - 1) return null;
  const touching = (above: OcrLine, below: OcrLine) =>
    above.bottom == null || below.top == null || above.top == null || below.top - above.bottom < (above.bottom - above.top) * 0.8;
  let first = lastBig;
  while (first > 0 && big(between[first - 1]) && touching(between[first - 1], between[first])) first--;
  const join = (ls: { text: string }[]) => ls.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim();
  return { title: join(between.slice(first, lastBig + 1)), artist: join(between.slice(lastBig + 1)) };
}

const countryName = (cc: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(cc.toUpperCase())?.toLowerCase() ?? "";
  } catch {
    return "";
  }
};

// What a card may say instead of the English country name.
const COUNTRY_ALIASES: Record<string, string> = {
  usa: "US", us: "US", "united states of america": "US", america: "US",
  uk: "GB", "great britain": "GB", britain: "GB", england: "GB", scotland: "GB", wales: "GB", "northern ireland": "GB",
};

/**
 * Picks the city the card means from the city search results: one in the place after the comma
 * (country, its short name, or a state or region), else an exact name match anywhere.
 */
export function pickCity(card: NonNullable<CardRead["city"]>, cities: City[]): City | null {
  const name = card.name.toLowerCase();
  const exact = (c: City) => c.name.toLowerCase() === name;
  const place = card.country?.toLowerCase().replace(/\./g, "").trim();
  if (!place) return cities.find(exact) ?? null;
  const there = cities.filter(
    (c) =>
      countryName(c.country) === place ||
      c.country.toLowerCase() === place ||
      COUNTRY_ALIASES[place] === c.country.toUpperCase() ||
      c.region?.toLowerCase() === place,
  );
  return there.find(exact) ?? there[0] ?? cities.find(exact) ?? null;
}

const same = (a: Profile[keyof Profile], b: Profile[keyof Profile]) =>
  a === b || (typeof a === "object" && typeof b === "object" && a?.id === b?.id);

/**
 * The fields read from screenshots that may go into the form: only those the user hasn't changed
 * since the read started (`before`), so a correction typed during a read isn't overwritten.
 */
export function keepEdits(now: Profile, before: Profile, read: Partial<Profile>): Partial<Profile> {
  return Object.fromEntries(
    Object.entries(read).filter(([k]) => same(now[k as keyof Profile], before[k as keyof Profile])),
  ) as Partial<Profile>;
}
