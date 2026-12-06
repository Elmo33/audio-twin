import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { DECOY_ARTISTS, DECOY_SONGS, buildFromRows, countMusicConfirmed, getCheck, grade, passed, saveCheck } from "@/lib/music-check";
import { emptyProfile, type Profile } from "@/lib/types";

const card: Profile = {
  ...emptyProfile(),
  artist_a: "Sam Fender", artist_b: "Arctic Monkeys", gifted_song: "Seventeen Going Under", gifted_artist: "Sam Fender", gifted_plays: 42,
};
const rows = [
  { artist_a: "Bon Iver", artist_b: "sam fender", gifted_song: "Holocene", gifted_artist: "Bon Iver" }, // one is the card's own artist
  { artist_a: "Big Thief", artist_b: "Bon Iver", gifted_song: "holocene", gifted_artist: null }, // repeats
  { artist_a: "Mitski", artist_b: "Radiohead", gifted_song: "Seventeen Going Under", gifted_artist: "Sam Fender" }, // the card's own song
  { artist_a: "SZA", artist_b: "Yves", gifted_song: "Kyoto", gifted_artist: "Phoebe Bridgers" },
  { artist_a: null, artist_b: null, gifted_song: "Go", gifted_artist: "ADÉLA" },
];
const seed = Buffer.from("a".repeat(64), "hex");

describe("music check options", () => {
  it("hides the card's two artists and its song among decoys, without repeats or giveaways", () => {
    const check = buildFromRows(card, rows, seed)!;
    expect(check.artists).toHaveLength(2 + DECOY_ARTISTS);
    expect([...check.artists].sort()).toEqual(["Arctic Monkeys", "Big Thief", "Bon Iver", "Mitski", "Radiohead", "Sam Fender"]);
    expect(check.songs).toHaveLength(1 + DECOY_SONGS);
    expect(check.songs!.map((s) => s.title.toLowerCase()).sort()).toEqual(["go", "holocene", "kyoto", "seventeen going under"]);
  });

  it("gives the same options in the same order every time for the same pair", () => {
    expect(buildFromRows(card, rows, seed)).toEqual(buildFromRows(card, rows, seed));
    const other = buildFromRows(card, rows, Buffer.from("b".repeat(64), "hex"))!;
    expect([...other.artists].sort()).toEqual([...buildFromRows(card, rows, seed)!.artists].sort());
  });

  it("asks only about the artists when the card has no gifted song", () => {
    expect(buildFromRows({ ...card, gifted_song: null }, rows, seed)!.songs).toBeNull();
  });

  it("can't check a card without two different artists, or without enough decoys", () => {
    expect(buildFromRows({ ...card, artist_b: null }, rows, seed)).toBeNull();
    expect(buildFromRows({ ...card, artist_b: "SAM FENDER" }, rows, seed)).toBeNull();
    expect(buildFromRows(card, rows.slice(0, 1), seed)).toBeNull();
  });
});

describe("music check grading", () => {
  const check = buildFromRows(card, rows, seed)!;

  it("passes only with both artists and the song", () => {
    expect(passed(grade(card, check, ["Arctic Monkeys", "Sam Fender"], "Seventeen Going Under")!)).toBe(true);
    expect(grade(card, check, ["Sam Fender", "Mitski"], "Seventeen Going Under")).toEqual({ artistsOk: false, songOk: true });
    expect(grade(card, check, ["Arctic Monkeys", "Sam Fender"], "Kyoto")).toEqual({ artistsOk: true, songOk: false });
    expect(passed({ artistsOk: true, songOk: false })).toBe(false);
  });

  it("refuses picks that aren't two of the options plus one of the songs", () => {
    expect(grade(card, check, ["Sam Fender"], "Kyoto")).toBeNull();
    expect(grade(card, check, ["Sam Fender", "Sam Fender"], "Kyoto")).toBeNull();
    expect(grade(card, check, ["Sam Fender", "Arctic Monkeys", "Mitski"], "Kyoto")).toBeNull();
    expect(grade(card, check, ["Sam Fender", "Someone Else"], "Kyoto")).toBeNull();
    expect(grade(card, check, ["Sam Fender", "Arctic Monkeys"], null)).toBeNull();
  });

  it("passes on the artists alone when the card has no song", () => {
    const noSong = { ...card, gifted_song: null };
    const c = buildFromRows(noSong, rows, seed)!;
    expect(passed(grade(noSong, c, ["Sam Fender", "Arctic Monkeys"], null)!)).toBe(true);
  });
});

describe("music check storage and count", () => {
  const user = async (policy: 1 | 2, hoursAgo: number, contact: string | null = null) => {
    const [{ id }] = await sql<{ id: string }[]>`
      INSERT INTO users (token_hash, alias, policy, contact, created_at)
      VALUES (${randomUUID()}, 'music-test', ${policy}, ${contact}, now() - make_interval(hours => ${hoursAgo})) RETURNING id`;
    return id;
  };
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = 'music-test'`;
    await sql.end();
  });

  it("keeps one try per card", async () => {
    const [a, b] = [await user(2, 30), await user(2, 20)];
    expect(await saveCheck(a, b, { artistsOk: false, songOk: null })).toBe(true);
    expect(await saveCheck(a, b, { artistsOk: true, songOk: true })).toBe(false);
    expect(await getCheck(a, b)).toEqual({ artistsOk: false, songOk: null });
    expect(await getCheck(b, a)).toBeNull();
  });

  it("counts passed checks as pairs of people, leaving out cards made together, v1 cards and one person's own cards", async () => {
    const before = await countMusicConfirmed();
    const [a, b] = [await user(2, 30), await user(2, 20)];
    await saveCheck(a, b, { artistsOk: true, songOk: true });
    await saveCheck(b, a, { artistsOk: true, songOk: null }); // the same pair, the other way: still one
    const [c, d] = [await user(2, 10), await user(2, 10)]; // made together
    await saveCheck(c, d, { artistsOk: true, songOk: true });
    const [e, f] = [await user(2, 50), await user(1, 40)]; // one is back on v1
    await saveCheck(e, f, { artistsOk: true, songOk: true });
    const [g, h] = [await user(2, 70, "@same"), await user(2, 60, "@Same ")]; // one person, two cards
    await saveCheck(g, h, { artistsOk: true, songOk: true });
    const [i, j] = [await user(2, 90), await user(2, 80)]; // failed
    await saveCheck(i, j, { artistsOk: true, songOk: false });
    expect(await countMusicConfirmed()).toBe(before + 1);
  });
});
