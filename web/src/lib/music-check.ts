import "server-only";
import { createHash } from "node:crypto";
import { sql } from "./db";
import { MADE_TOGETHER_SEC, norm } from "./match";
import type { Profile } from "./types";

/**
 * The one check that proves a twin, one-way or both ways: the person a card describes picks, blind,
 * the two artists on that card from six names, and the card's gifted song (from their own library)
 * from four. Spotify matched on those two artists and took the song from the twin's top tracks, so the
 * real twin knows them in seconds; a stranger who only fits the city, age and sign guesses both right
 * about 1 time in 60 (1 in 15 for the artists, 1 in 4 for the song).
 *
 * Only for v2 cards on both sides (the v2 privacy policy says cards' artists and songs may be shown
 * this way; v1 promises a value is shown only when it matches). The server action checks that.
 *
 * Nothing on the card is revealed: the right answers sit among decoys taken from other cards. The
 * options are the same every time for the same two people, so reloading can't be used to narrow them
 * down, and each person gets one try (music_checks' primary key).
 */

export const DECOY_ARTISTS = 4;
export const DECOY_SONGS = 3;

export type Song = { title: string; artist: string | null };
export type MusicCheck = { artists: string[]; songs: Song[] | null };

/** A small seeded generator, so the same pair always gets the same options in the same order. */
function seeded(seed: Buffer) {
  let i = 0;
  let block = seed;
  return () => {
    if (i + 4 > block.length) {
      block = createHash("sha256").update(block).digest();
      i = 0;
    }
    const n = block.readUInt32BE(i);
    i += 4;
    return n / 2 ** 32;
  };
}

function shuffle<T>(list: T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const seedFor = (cardUser: string, checker: string) => createHash("sha256").update(`music-check|${cardUser}|${checker}`).digest();

/** A uuid-shaped point in the users' id space to start reading decoys from: cheap (the primary key) and fixed per pair. */
const startFor = (seed: Buffer) => {
  const h = seed.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};

type DecoyRow = { artist_a: string | null; artist_b: string | null; gifted_song: string | null; gifted_artist: string | null };

/** Picks decoys from rows, skipping anything that matches the right answers or repeats. Exported for tests. */
export function buildFromRows(card: Profile, rows: DecoyRow[], seed: Buffer): MusicCheck | null {
  if (!card.artist_a || !card.artist_b || norm(card.artist_a) === norm(card.artist_b)) return null;
  const rand = seeded(seed);
  const taken = new Set([norm(card.artist_a), norm(card.artist_b)]);
  const decoyArtists: string[] = [];
  for (const r of rows) {
    for (const a of [r.artist_a, r.artist_b]) {
      if (!a || decoyArtists.length >= DECOY_ARTISTS) continue;
      const k = norm(a);
      if (!k || taken.has(k)) continue;
      taken.add(k);
      decoyArtists.push(a.trim());
    }
  }
  if (decoyArtists.length < DECOY_ARTISTS) return null;

  let songs: Song[] | null = null;
  if (card.gifted_song) {
    const seen = new Set([norm(card.gifted_song)]);
    const decoys: Song[] = [];
    // From the other end of the rows than the artists, so a decoy song's artist isn't also a decoy artist.
    for (const r of [...rows].reverse()) {
      if (!r.gifted_song || decoys.length >= DECOY_SONGS) continue;
      const k = norm(r.gifted_song);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      decoys.push({ title: r.gifted_song.trim(), artist: r.gifted_artist?.trim() || null });
    }
    if (decoys.length === DECOY_SONGS) {
      songs = shuffle([{ title: card.gifted_song.trim(), artist: card.gifted_artist?.trim() || null }, ...decoys], rand);
    }
  }
  return { artists: shuffle([card.artist_a.trim(), card.artist_b.trim(), ...decoyArtists], rand), songs };
}

/**
 * The options `checker` sees for `cardUser`'s card (which describes `checker`). Null when the card
 * can't be checked: its two artists are missing or the same.
 */
export async function buildCheck(cardUser: string, checker: string, card: Profile): Promise<MusicCheck | null> {
  const seed = seedFor(cardUser, checker);
  const start = startFor(seed);
  // Decoys come from v2 cards only (the v2.* views), and never from an under-18 card.
  const fetch = (after: string) => sql<DecoyRow[]>`
    SELECT p.artist_a, p.artist_b, p.gifted_song, p.gifted_artist FROM v2.profiles p
    WHERE p.kind = 'twin' AND p.user_id > ${after}::uuid AND p.user_id NOT IN (${cardUser}, ${checker})
      AND NOT EXISTS (SELECT 1 FROM profiles q WHERE q.user_id = p.user_id AND q.age < 18)
    ORDER BY p.user_id LIMIT 40`;
  let rows: DecoyRow[] = await fetch(start);
  // Near the end of the id space: wrap around.
  if (rows.length < 40) rows = [...rows, ...(await fetch("00000000-0000-0000-0000-000000000000"))];
  return buildFromRows(card, rows, seed);
}

export type Grade = { artistsOk: boolean; songOk: boolean | null };

/** Grades picks against the card. Exactly two artists; one song when the check has songs. */
export function grade(card: Profile, check: MusicCheck, artists: string[], song: string | null): Grade | null {
  const picked = [...new Set(artists)];
  if (picked.length !== 2 || picked.some((a) => !check.artists.includes(a))) return null;
  if (check.songs && (song == null || !check.songs.some((s) => s.title === song))) return null;
  const want = new Set([norm(card.artist_a), norm(card.artist_b)]);
  const artistsOk = picked.every((a) => want.has(norm(a)));
  const songOk = check.songs ? norm(song) === norm(card.gifted_song) : null;
  return { artistsOk, songOk };
}

export const passed = (g: { artistsOk: boolean; songOk: boolean | null }) => g.artistsOk && g.songOk !== false;

/** This person's check of that card, if they've taken it. */
export async function getCheck(checker: string, cardUser: string): Promise<Grade | null> {
  const [row] = await sql<{ artists_ok: boolean; song_ok: boolean | null }[]>`
    SELECT artists_ok, song_ok FROM music_checks WHERE user_id = ${checker} AND card_user = ${cardUser}`;
  return row ? { artistsOk: row.artists_ok, songOk: row.song_ok } : null;
}

/** Stores the one try. False when there already was one. */
export async function saveCheck(checker: string, cardUser: string, g: Grade): Promise<boolean> {
  const rows = await sql`
    INSERT INTO music_checks (user_id, card_user, artists_ok, song_ok)
    VALUES (${checker}, ${cardUser}, ${g.artistsOk}, ${g.songOk})
    ON CONFLICT DO NOTHING RETURNING 1`;
  return rows.length > 0;
}

/**
 * Twins confirmed by their own music, as pairs of people (accounts with the same contact are one
 * person), for the home page. Cards made together don't count (MADE_TOGETHER_SEC): one person with
 * two cards knows both answers. Under-18 cards are left out, and so is anyone back on v1.
 */
export async function countMusicConfirmed(): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT count(DISTINCT (least(kx, ky), greatest(kx, ky)))::int AS n FROM (
      SELECT
        coalesce(lower(nullif(trim(ux.contact), '')), ux.id::text) AS kx,
        coalesce(lower(nullif(trim(uy.contact), '')), uy.id::text) AS ky
      FROM music_checks m
      JOIN users ux ON ux.id = m.user_id AND ux.policy = 2
      JOIN users uy ON uy.id = m.card_user AND uy.policy = 2
      WHERE m.artists_ok AND m.song_ok IS NOT FALSE
        AND abs(extract(epoch FROM ux.created_at - uy.created_at)) >= ${MADE_TOGETHER_SEC}
        AND NOT EXISTS (SELECT 1 FROM profiles q WHERE q.user_id IN (m.user_id, m.card_user) AND q.age < 18)
    ) k WHERE kx <> ky`;
  return n;
}
