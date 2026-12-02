import { LISTENING_AGES, LISTEN_TIMES, STAR_SIGNS, type Profile } from "./types";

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

/** One OCR line and the median height of its x-height letters (a, e, o…), a stand-in for font size. */
export type OcrLine = { text: string; size: number | null };

/** The slice of Tesseract's `blocks` output that `ocrLines` reads. */
export type OcrBlock = {
  paragraphs: { lines: { text: string; words: { symbols: { text: string; bbox: { y0: number; y1: number } }[] }[] }[] }[];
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
        return { text: l.text.trim(), size: hs.length ? hs[hs.length >> 1] : null };
      }),
    ),
  );
}

// On narrow screens a two-column value wraps and OCR interleaves the columns:
// "Early September" / "morning 2011". Allow up to two foreign words inside a value.
const gapped = (phrase: string) => phrase.toLowerCase().split(" ").join(" (?:\\S+ ){0,2}");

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

  if (/close\s*to/i.test(flat)) return { screen: "profile", ...parseProfile(lines) };
  if (/hop from|how you'?re connected/i.test(flat)) return { screen: "connection", city: null, fields: parseConnection(flat) };
  if (/twin'?s library|played it \d/i.test(flat)) {
    return { screen: "library", city: null, fields: parseLibrary(lines, sized) };
  }
  return { screen: null, city: null, fields: {} };
}

/**
 * The card is two columns, so OCR puts label pairs on one line ("Age Star sign") and their values
 * on the next ("33 Gemini"). Values are found by vocabulary or by position under their label.
 */
function parseProfile(lines: string[]): Omit<CardRead, "screen"> {
  const flat = ` ${words(lines.join(" "))} `;
  const fields: CardRead["fields"] = {};

  const sign = STAR_SIGNS.find((s) => flat.includes(` ${s.toLowerCase()} `));
  if (sign) fields.star_sign = sign;
  const listens = LISTENS_BY_LENGTH.find((s) => new RegExp(` ${gapped(s)} `).test(flat));
  if (listens) fields.listens = listens;
  const joined = flat.match(new RegExp(` (${MONTHS.join("|")}) (?:\\S+ ){0,2}(20[0-3]\\d) `));
  if (joined) {
    fields.joined_month = MONTHS.indexOf(joined[1]) + 1;
    fields.joined_year = Number(joined[2]);
  }
  const age = findAge(lines);
  if (age != null) fields.age = age;

  return { city: findCity(lines), fields };
}

function findAge(lines: string[]): number | null {
  const label = lines.findIndex((l) => /\bage\b/i.test(l));
  if (label < 0) return null;
  for (const line of lines.slice(label, label + 3)) {
    const hit = line.replace(/\bage\b/gi, "").match(/(?<!\d)(\d{2})(?!\d)/);
    if (hit) {
      const age = Number(hit[1]);
      if (age >= 10 && age <= 100) return age;
    }
  }
  return null;
}

function findCity(lines: string[]): CardRead["city"] {
  const label = lines.findIndex((l) => /close\s*to/i.test(l));
  if (label < 0) return null;
  // The name can wrap onto a second line; it ends where the "Age" label starts.
  const after = lines[label].replace(/^.*close\s*to/i, "").trim();
  const parts = [after];
  for (const line of lines.slice(label + 1, label + 3)) {
    if (/\bage\b/i.test(line)) break;
    parts.push(line);
  }
  const raw = parts.join(" ").replace(/[;:]/g, ",").replace(/[^\p{L}\p{M}\s,.'-]/gu, "").replace(/\s+/g, " ").trim();
  if (!raw) return null;
  const comma = raw.lastIndexOf(",");
  const name = (comma < 0 ? raw : raw.slice(0, comma)).trim();
  const country = comma < 0 ? null : raw.slice(comma + 1).trim() || null;
  return name.length >= 2 ? { name, country } : null;
}

/**
 * The connection screen is one sentence built from parts, e.g. "You two hop from Moriarty to Miracle
 * Musical without missing a beat. Your listening ages are both in the 30s. And you share French
 * Indie Pop as a top genre." The song and shared-artists phrasings follow the site's own hints.
 */
function parseConnection(flat: string): CardRead["fields"] {
  const fields: CardRead["fields"] = {};
  const hop = flat.match(/hop from (.+?) to (.+?)(?: without\b|[.!])/i);
  if (hop) {
    fields.artist_a = hop[1].trim();
    fields.artist_b = hop[2].trim();
  }
  const age = flat.match(/both in (?:the|their) (\d0s)\b/i)?.[1];
  if (age && (LISTENING_AGES as readonly string[]).includes(age)) fields.listening_age = age;
  const genre = flat.match(/share (.+?) as (?:a|your) top genre/i)?.[1];
  if (genre) fields.genre = genre.trim();
  const song = flat.match(/played (.+?) by (.+?) more than ([\d,]+) times/i);
  if (song) {
    fields.song = song[1].trim();
    fields.song_artist = song[2].trim();
    fields.play_threshold = count(song[3]);
  }
  const shared = flat.match(/(\d+) of (?:your|our) top artists/i)?.[1];
  if (shared) fields.shared_artists = Number(shared);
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

function splitBySize(sized: OcrLine[]) {
  const head = sized.findIndex((l) => /library/i.test(l.text));
  const plays = sized.findIndex((l) => /played it [\d,]+/i.test(l.text));
  if (head < 0 || plays <= head + 1) return null;
  const between = sized.slice(head + 1, plays).filter((l) => l.size != null) as { text: string; size: number }[];
  const max = Math.max(...between.map((l) => l.size));
  const big = (l: { size: number }) => l.size >= max * 0.8;
  const lastBig = between.findLastIndex(big);
  if (lastBig < 0 || lastBig === between.length - 1) return null;
  let first = lastBig;
  while (first > 0 && big(between[first - 1])) first--;
  const join = (ls: { text: string }[]) => ls.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim();
  return { title: join(between.slice(first, lastBig + 1)), artist: join(between.slice(lastBig + 1)) };
}
