import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "@/lib/copy";
import { buildSharePayload, shareUrl } from "@/lib/share";
import { PUBLIC_HOST, PUBLIC_ORIGIN } from "@/lib/site";

const TOKEN = "Zk3QpR7uSECRETtoken000";
const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

describe("share payload never leaks the private session", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("links to the public homepage even when opened from a private recovery URL", () => {
    vi.stubGlobal("location", new URL(`http://localhost:3000/r/${TOKEN}?ref=deftones-fanpage&utm_source=x`));
    expect(shareUrl()).toBe(`${PUBLIC_ORIGIN}/`);
    expect(shareUrl()).not.toContain(TOKEN);
    expect(shareUrl()).not.toContain("?");
  });

  it("contains only the message, the public link and the opted-in twin-card city", () => {
    const plain = buildSharePayload(t, null);
    expect(plain.text).toBe(t.share.message);
    expect(plain.story).toEqual({ message: t.share.message, cityCaption: null, city: null, findAt: t.share.findAt, host: PUBLIC_HOST });

    const withCity = buildSharePayload(t, "  Świętochłowice ");
    expect(withCity.text).toContain("Świętochłowice");
    expect(withCity.url).toBe(plain.url);
    expect(withCity.url).not.toContain("Świętochłowice");

    for (const p of [plain, withCity]) {
      expect(p.url).not.toMatch(/[?#]/);
      expect(JSON.stringify(p)).not.toMatch(/\/r\/|token|ref=/i);
    }
  });

  it("share code paths never touch the token, ids or contact", () => {
    for (const file of ["components/ShareSearch.tsx", "lib/share.ts", "lib/story.ts"]) {
      expect(src(file)).not.toMatch(/\btoken\b|\.contact\b|user\.id|location\.(href|origin)/);
    }
  });

  it("the matches page hands ShareSearch nothing but the twin-card city", () => {
    const usages = src("app/matches/page.tsx").match(/<ShareSearch[^>]*\/>/g) ?? [];
    expect(usages.length).toBeGreaterThan(0);
    for (const u of usages) {
      const props = [...u.matchAll(/(\w+)=/g)].map((m) => m[1]);
      expect(props.every((p) => p === "twinCardCity" || p === "variant")).toBe(true);
    }
  });
});
