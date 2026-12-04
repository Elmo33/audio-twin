import { describe, expect, it } from "vitest";
import { cleanAnalyticsUrl } from "@/components/TimedAnalytics";

describe("cleanAnalyticsUrl", () => {
  it("drops query strings and fragments", () => {
    expect(cleanAnalyticsUrl("https://www.audiotwinapp.com/?ref=share#x")).toBe("https://www.audiotwinapp.com/");
    expect(cleanAnalyticsUrl("https://www.audiotwinapp.com/migrate?h=secret")).toBe("https://www.audiotwinapp.com/migrate");
  });
  it("replaces a match's card id and any link token", () => {
    expect(cleanAnalyticsUrl("https://www.audiotwinapp.com/matches/3f2a9c1e-0000-4000-8000-000000000000")).toBe(
      "https://www.audiotwinapp.com/matches/[id]",
    );
    expect(cleanAnalyticsUrl("https://www.audiotwinapp.com/r/abc_DEF-123")).toBe("https://www.audiotwinapp.com/r/[token]");
    expect(cleanAnalyticsUrl("https://www.audiotwinapp.com/matches")).toBe("https://www.audiotwinapp.com/matches");
  });
});
