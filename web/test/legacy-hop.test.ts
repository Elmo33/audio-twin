import { describe, expect, it } from "vitest";
import { legacyCheckedCookie, shouldCheckLegacy } from "@/lib/legacy-hop";

const HOST = "www.audiotwinapp.com";

describe("checking the old host for a saved card", () => {
  it("goes once on the production host when the browser hasn't checked yet", () => {
    expect(shouldCheckLegacy("", HOST, HOST)).toBe(true);
    expect(shouldCheckLegacy("twin_ref=x; other=1", HOST, HOST)).toBe(true);
  });

  it("doesn't go again once the flag is set", () => {
    expect(shouldCheckLegacy("a=1; twin_legacy_checked=1; b=2", HOST, HOST)).toBe(false);
  });

  it("never bounces preview or local builds to production", () => {
    expect(shouldCheckLegacy("", "audio-twin-git-x.vercel.app", HOST)).toBe(false);
    expect(shouldCheckLegacy("", "localhost:3000", HOST)).toBe(false);
  });

  it("can't loop when the browser refuses cookies: the flag that didn't stick means stay", () => {
    // LegacyCardHop sets the flag, then asks again with what the browser kept. Kept: it goes. Refused:
    // document.cookie still lacks the flag, so the second check says "go" and the component stays put.
    const kept = `x=1; ${legacyCheckedCookie(true).split(";")[0]}`;
    expect(shouldCheckLegacy(kept, HOST, HOST)).toBe(false);
  });

  it("writes a year-long, site-wide flag", () => {
    expect(legacyCheckedCookie(true)).toBe("twin_legacy_checked=1; max-age=31536000; path=/; samesite=lax; secure");
    expect(legacyCheckedCookie(false)).not.toContain("secure");
  });
});
