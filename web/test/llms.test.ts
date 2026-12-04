import { describe, expect, it } from "vitest";
import { t } from "@/lib/copy";
import { llmsText } from "@/lib/llms";

describe("llmsText", () => {
  const text = llmsText("https://example.test");

  it("follows the llms.txt layout: title, summary, then link sections", () => {
    expect(text.startsWith("# Audio Twin\n\n> ")).toBe(true);
    expect(text).toMatch(/^## Pages$/m);
    expect(text).toMatch(/^## Optional$/m);
  });

  it("links the public pages on the given origin", () => {
    for (const path of ["/find", "/how-it-works", "/privacy", "/terms"]) {
      expect(text).toContain(`](https://example.test${path})`);
    }
  });

  it("carries every FAQ answer from the how-it-works page", () => {
    for (const { q, a } of t.how.faq) {
      expect(text).toContain(`### ${q}\n\n${a}`);
    }
  });

  it("has no unfilled placeholders", () => {
    expect(text).not.toMatch(/\{\w+\}|undefined|null/);
  });
});
