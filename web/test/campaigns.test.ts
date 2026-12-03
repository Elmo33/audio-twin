import { describe, expect, it } from "vitest";
import { campaignFromCookie, normalizeCampaign } from "@/lib/campaigns";

describe("campaign attribution", () => {
  it("keeps allowlisted slugs, groups everything else as other", () => {
    expect(normalizeCampaign("deftones-fanpage")).toBe("deftones-fanpage");
    expect(normalizeCampaign(" Deftones-Fanpage ")).toBe("deftones-fanpage");
    expect(normalizeCampaign("share")).toBe("share");
    expect(normalizeCampaign("someone-else")).toBe("other");
    expect(normalizeCampaign("https://evil.example/?token=abc")).toBe("other");
    expect(normalizeCampaign(["deftones-fanpage"])).toBe("other");
    expect(normalizeCampaign(null)).toBe("direct");
    expect(normalizeCampaign("")).toBe("direct");
  });

  it("re-validates tampered cookies", () => {
    expect(campaignFromCookie("deftones-fanpage")).toBe("deftones-fanpage");
    expect(campaignFromCookie("other")).toBe("other");
    expect(campaignFromCookie("made-up")).toBe("direct");
    expect(campaignFromCookie(undefined)).toBe("direct");
  });
});
