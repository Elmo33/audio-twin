import { describe, expect, it } from "vitest";
import { DRAFT_KEY, clearDraft, isDraftEmpty, loadDraft, parseDraft, saveDraft } from "@/lib/draft";
import { emptyProfile } from "@/lib/types";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe("FindFlow draft persistence", () => {
  it("round-trips a draft including city region through storage and clears cleanly", () => {
    const storage = memoryStorage();
    const draft = {
      twin: { ...emptyProfile(), age: 24, star_sign: "Leo", artist_a: "Radiohead" },
      me: { ...emptyProfile(), age: 25, city: { id: 1, name: "Vienna", country: "AT", region: "Vienna" } },
      alias: "Neon Fox",
      contact: "@neonfox",
      isAdult: true,
      step: 2,
    };

    saveDraft(storage, draft);
    expect(storage.getItem(DRAFT_KEY)).toBeTruthy();
    expect(loadDraft(storage)).toEqual(draft);

    clearDraft(storage);
    expect(loadDraft(storage)).toBeNull();
  });

  it("ignores corrupt JSON, strips malformed cities, and clamps out-of-range steps", () => {
    expect(parseDraft("{broken")).toBeNull();
    expect(parseDraft(JSON.stringify({ twin: {}, me: {}, step: 99 }))?.step).toBe(4);
    expect(parseDraft(JSON.stringify({ twin: {}, me: {}, step: -5 }))?.step).toBe(-1);
    expect(parseDraft(JSON.stringify({ twin: { city: { id: "bad" } }, me: {}, step: 0 }))?.twin.city).toBeNull();
  });

  it("identifies untouched intro drafts as empty", () => {
    const untouched = { twin: emptyProfile(), me: emptyProfile(), alias: "", contact: "", isAdult: false, step: -1 };
    expect(isDraftEmpty(untouched)).toBe(true);
    expect(isDraftEmpty({ ...untouched, step: 0 })).toBe(false);
    expect(isDraftEmpty({ ...untouched, alias: "Fox" })).toBe(false);
  });

  it("swallows storage errors gracefully", () => {
    const throwing = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadDraft(throwing)).toBeNull();
    expect(() =>
      saveDraft(throwing, { twin: emptyProfile(), me: emptyProfile(), alias: "", contact: "", isAdult: false, step: 0 }),
    ).not.toThrow();
    expect(() => clearDraft(throwing)).not.toThrow();
  });
});
