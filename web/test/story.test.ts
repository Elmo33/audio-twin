import { describe, expect, it } from "vitest";
import { wrap } from "@/lib/story";

// 10px per grapheme, so a 100px line fits 10 characters
const ctx = { measureText: (s: string) => ({ width: [...new Intl.Segmenter().segment(s)].length * 10 }) } as unknown as CanvasRenderingContext2D;

describe("story text wrapping", () => {
  it("wraps on spaces", () => {
    expect(wrap(ctx, "Is it you my twin", 100)).toEqual(["Is it you", "my twin"]);
  });

  it("breaks long single words and keeps accents intact", () => {
    const lines = wrap(ctx, "Świętochłowice-Południe", 100);
    expect(lines.join("")).toBe("Świętochłowice-Południe");
    expect(lines.every((l) => [...l].length <= 10)).toBe(true);
  });

  it("breaks text without spaces (CJK) at grapheme boundaries", () => {
    const lines = wrap(ctx, "東京都千代田区丸の内一丁目九番", 100);
    expect(lines.join("")).toBe("東京都千代田区丸の内一丁目九番");
    expect(lines).toHaveLength(2);
  });

  it("never splits combining sequences", () => {
    const decomposed = "Sa\u0303o Paulo"; // "São" with a combining tilde
    expect(wrap(ctx, decomposed, 30).join(" ")).toContain("a\u0303");
  });
});
