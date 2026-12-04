import { describe, expect, it } from "vitest";
import { t } from "@/lib/copy";
import { llmsFullText, llmsText } from "@/lib/llms";

const ORIGIN = "https://example.test";

describe("llmsText", () => {
  const text = llmsText(ORIGIN);

  it("follows the llms.txt layout: title, summary, then sections of links only", () => {
    expect(text.startsWith("# Audio Twin\n\n> ")).toBe(true);
    const sections = text.split(/^## /m).slice(1);
    expect(sections.map((s) => s.split("\n")[0])).toEqual(["Pages", "Optional"]);
    for (const section of sections) {
      const body = section.split("\n").slice(1).filter(Boolean);
      for (const line of body) expect(line).toMatch(/^- \[[^\]]+\]\(https:\/\/[^)]+\)(: .+)?$/);
    }
  });

  it("links the public pages, the FAQ and the full text on the given origin", () => {
    for (const path of ["/find", "/how-it-works", "/how-it-works#faq", "/privacy", "/terms", "/llms-full.txt"]) {
      expect(text).toContain(`](${ORIGIN}${path})`);
    }
  });

  it("states the how-it-works description once", () => {
    expect(text.split(t.how.description)).toHaveLength(2);
  });

  it("has no unfilled placeholders", () => {
    expect(text).not.toMatch(/\{\w+\}|undefined|null/);
  });
});

describe("llmsFullText", () => {
  const text = llmsFullText(ORIGIN);

  it("carries every FAQ answer from the how-it-works page", () => {
    for (const { q, a } of t.how.faq) expect(text).toContain(`### ${q}\n\n${a}`);
  });

  it("starts like llms.txt and has no unfilled placeholders", () => {
    expect(text.startsWith("# Audio Twin\n\n> ")).toBe(true);
    expect(text).not.toMatch(/\{\w+\}|undefined|null/);
  });
});
