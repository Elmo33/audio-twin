import { describe, expect, it } from "vitest";
import { emptyProfile, type Profile } from "@/lib/types";
import { ageOk, validateProfiles } from "@/lib/validate";

const city = { id: 2761369, name: "Vienna", country: "AT" };
const profile = (p: Partial<Profile>): Profile => ({ ...emptyProfile(), ...p });
const me = profile({ city, age: 25, joined_year: 2018 });
const card = { city, age: 24, star_sign: "Leo", listens: "Evening", joined_month: 3, joined_year: 2019 } as const;

describe("validateProfiles", () => {
  it("accepts a twin card without shared song, play count or genre", () => {
    expect(validateProfiles(profile({ ...card, artist_a: "Björk", artist_b: "Grimes" }), me)).toBeNull();
  });

  it("still requires the artist hop", () => {
    expect(validateProfiles(profile(card), me)).toEqual({ error: "twin_missing", fields: ["artist_a", "artist_b"] });
  });

  it("rejects a twin age under 18: Spotify only pairs people 18 or older", () => {
    const hop = { artist_a: "Björk", artist_b: "Grimes" };
    expect(validateProfiles(profile({ ...card, ...hop, age: 17 }), me)).toEqual({ error: "twin_too_young" });
    expect(validateProfiles(profile({ ...card, ...hop, age: 18 }), me)).toBeNull();
  });
});

describe("ageOk", () => {
  it("allows a blank age and 18+, not under 18", () => {
    expect(ageOk(null)).toBe(true);
    expect(ageOk(18)).toBe(true);
    expect(ageOk(17)).toBe(false);
    expect(ageOk(16)).toBe(false);
  });
});
