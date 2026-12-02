import { describe, expect, it } from "vitest";
import { DRAFT_VERSION, parseDraft, type Draft } from "@/lib/draft";
import { emptyProfile, type Profile } from "@/lib/types";

const city = { id: 2761369, name: "Vienna", country: "AT", region: null };
const profile = (p: Partial<Profile>): Profile => ({ ...emptyProfile(), ...p });
const draft: Draft = {
  v: DRAFT_VERSION,
  twin: profile({ city, age: 24, star_sign: "Leo", artist_a: "Björk" }),
  me: profile({ city, joined_year: 2018 }),
  alias: "Velvet Otter",
  isAdult: true,
  step: 3,
  submitKey: "0123456789abcdef0123",
};
const stored = (d: unknown) => JSON.stringify(d);

describe("parseDraft", () => {
  it("restores a draft the form saved", () => {
    expect(parseDraft(stored(draft))).toEqual(draft);
  });

  it("ignores no draft, broken JSON and non-objects", () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft("{not json")).toBeNull();
    expect(parseDraft(stored(42))).toBeNull();
    expect(parseDraft(stored([draft]))).toBeNull();
  });

  it("drops a draft from another version of the form", () => {
    expect(parseDraft(stored({ ...draft, v: undefined }))).toBeNull();
    expect(parseDraft(stored({ ...draft, v: DRAFT_VERSION + 1 }))).toBeNull();
  });

  it("drops field values the form couldn't render, keeping the rest", () => {
    const d = parseDraft(
      stored({
        ...draft,
        twin: { ...draft.twin, star_sign: ["Leo"], age: "abc", artist_b: { name: "x" }, city: { id: 1, name: 5, country: "AT" } },
        me: "not a profile",
        alias: { first: "x" },
        isAdult: "yes",
        step: 2.5,
        submitKey: "short",
      }),
    )!;
    expect(d.twin).toEqual(profile({ artist_a: "Björk" }));
    expect(d.me).toEqual(emptyProfile());
    expect(d).toMatchObject({ alias: "", isAdult: false, step: 0, submitKey: null });
  });

  it("fills fields a draft is missing, so every one is null rather than undefined", () => {
    const d = parseDraft(stored({ ...draft, twin: { age: 30 } }))!;
    expect(d.twin).toEqual(profile({ age: 30 }));
  });

  it("drops a negative step", () => {
    expect(parseDraft(stored({ ...draft, step: -1 }))!.step).toBe(0);
  });
});
