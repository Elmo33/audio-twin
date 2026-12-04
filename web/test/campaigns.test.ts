import { describe, expect, it } from "vitest";
import { normalizeCampaign, withCampaign } from "@/lib/campaigns";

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

  it("carries only a known campaign on to the next page", () => {
    expect(withCampaign("/find", "?ref=share")).toBe("/find?ref=share");
    expect(withCampaign("/find", "?ref=Deftones-Fanpage&utm=x")).toBe("/find?ref=deftones-fanpage");
    expect(withCampaign("/find", "?ref=made-up")).toBe("/find");
    expect(withCampaign("/find", "")).toBe("/find");
  });
});
