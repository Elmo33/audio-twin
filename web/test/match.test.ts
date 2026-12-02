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

  it("tells apart titles in non-Latin scripts", () => {
    for (const [x, y] of [
      ["사랑", "이별"],
      ["Αγάπη", "Φως"],
      ["حب", "نور"],
      ["אהבה", "אור"],
      ["รัก", "ฝน"],
    ]) {
      const r = scoreMatch(profile({ song: x }), profile({}), profile({ song: y }), profile({}), null, null);
      expect(r.connection.find((f) => f.key === "song")?.ok).toBe(false);
      const same = scoreMatch(profile({ song: x }), profile({}), profile({ song: ` ${x}! ` }), profile({}), null, null);
      expect(same.connection.find((f) => f.key === "song")?.ok).toBe(true);
    }
  });

  it("skips fields one card doesn't show", () => {
    const r = scoreMatch(profile({ ...card, song: "Ribs" }), profile({}), profile(card), profile({}), null, null);
    expect(r.connection.map((f) => f.key)).toEqual(["artists"]);
  });
});
