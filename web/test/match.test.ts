import { describe, expect, it } from "vitest";
import { scoreMatch } from "@/lib/match";
import { emptyProfile, type Profile } from "@/lib/types";

const profile = (p: Partial<Profile>): Profile => ({ ...emptyProfile(), ...p });
const card = { artist_a: "Suki Waterhouse", artist_b: "PiNKII" };

describe("connection scoring", () => {
  it("compares top-artist overlap and listening age when both cards have them", () => {
    const a = profile({ ...card, shared_artists: 19, listening_age: "20s" });
    const r = scoreMatch(a, profile({}), profile({ ...card, shared_artists: 19, listening_age: "20s" }), profile({}), null, null);
    expect(r.connection.map((f) => [f.key, f.ok])).toEqual([
      ["artists", true],
      ["shared_artists", true],
      ["listening_age", true],
    ]);
    const miss = scoreMatch(a, profile({}), profile({ ...card, shared_artists: 13 }), profile({}), null, null);
    expect(miss.connection.find((f) => f.key === "shared_artists")?.ok).toBe(false);
  });

  it("skips fields one card doesn't show", () => {
    const r = scoreMatch(profile({ ...card, song: "Ribs" }), profile({}), profile(card), profile({}), null, null);
    expect(r.connection.map((f) => f.key)).toEqual(["artists"]);
  });

  it("preserves non-Latin scripts like Hangul, Arabic, and Devanagari without false matches", () => {
    const a = profile({ ...card, song: "봄날", genre: "케이팝" });
    const bSame = profile({ ...card, song: "봄날", genre: "케이팝" });
    const bDiff = profile({ ...card, song: "밤양갱", genre: "인디" });

    const hit = scoreMatch(a, profile({}), bSame, profile({}), null, null);
    expect(hit.connection.find((f) => f.key === "song")?.ok).toBe(true);
    expect(hit.connection.find((f) => f.key === "genre")?.ok).toBe(true);

    const miss = scoreMatch(a, profile({}), bDiff, profile({}), null, null);
    expect(miss.connection.find((f) => f.key === "song")?.ok).toBe(false);
    expect(miss.connection.find((f) => f.key === "genre")?.ok).toBe(false);
  });

  it("skips punctuation-only fields instead of matching empty strings", () => {
    const a = profile({ ...card, song: "???", genre: "---" });
    const b = profile({ ...card, song: "!!!", genre: "..." });
    const r = scoreMatch(a, profile({}), b, profile({}), null, null);
    expect(r.connection.map((f) => f.key)).toEqual(["artists"]);
  });

  it("does not count duplicate artists as a full pair match", () => {
    const dup = profile({ artist_a: "The Beatles", artist_b: "The Beatles (Remastered)" });
    const other = profile({ artist_a: "The Beatles", artist_b: "Radiohead" });
    const r = scoreMatch(dup, profile({}), other, profile({}), null, null);
    expect(r.connection.find((f) => f.key === "artists")).toBeUndefined();
  });
});
