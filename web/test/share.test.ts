import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "@/lib/copy";
import { normalizeCampaign } from "@/lib/campaigns";
import { buildSharePayload, pickTwinCard, shareUrl } from "@/lib/share";
import { emptyProfile, type Profile } from "@/lib/types";
import { PUBLIC_HOST, PUBLIC_ORIGIN } from "@/lib/site";

const TOKEN = "Zk3QpR7uSECRETtoken000";
const profile: Profile = {
  ...emptyProfile(),
  city: { id: 1, name: "Lisbon", country: "PT" },
  age: 24, star_sign: "Libra", listens: "Late night", joined_month: 3, joined_year: 2019,
  artist_a: "Artist A", artist_b: "Artist B", genre: "shoegaze",
  song: "Secret Song", song_artist: "Secret Artist", play_threshold: 41, shared_artists: 3,
  gifted_song: "Gift Song", gifted_artist: "Gift Artist", gifted_plays: 12,
};
const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

describe("share payload never leaks the private session", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("links to the public homepage with only the fixed share ref, even from a private recovery URL", () => {
    vi.stubGlobal("location", new URL(`http://localhost:3000/r/${TOKEN}?ref=deftones-fanpage&utm_source=x`));
    expect(shareUrl()).toBe(`${PUBLIC_ORIGIN}/?ref=share`);
    expect(shareUrl()).not.toContain(TOKEN);
    expect(normalizeCampaign(new URL(shareUrl()).searchParams.get("ref"))).toBe("share");
  });

  it("contains only the message, the public link and the twin-card summary", () => {
    const plain = buildSharePayload(t, null);
    expect(plain.text).toBe(t.share.message);
    expect(plain.story).toEqual({
      message: t.share.message, cityCaption: null, city: null, facts: null, findAt: t.share.findAt, host: PUBLIC_HOST,
    });

    const card = pickTwinCard({ ...profile, city: { id: 1, name: "  Świętochłowice ", country: "PL" } });
    const withCard = buildSharePayload(t, card);
    expect(withCard.text).toContain("Świętochłowice");
    expect(withCard.text).toContain("24 · Libra · Late night listener · Joined 2019");
    expect(withCard.story.facts).toBe("24 · Libra · Late night listener · Joined 2019");
    expect(withCard.url).toBe(plain.url);
    expect(withCard.url).not.toContain("Świętochłowice");

    for (const p of [plain, withCard]) {
      expect(p.url).not.toContain("#");
      expect(JSON.stringify(p)).not.toMatch(/\/r\/|token/i);
    }
  });

  it("never puts the connection screen on a poster, so a copied poster can't fake a match", () => {
    const card = pickTwinCard(profile)!;
    expect(Object.keys(card).sort()).toEqual(["age", "city", "joined_year", "listens", "star_sign"]);
    const json = JSON.stringify(buildSharePayload(t, card));
    for (const secret of ["Secret Song", "Secret Artist", "Artist A", "Artist B", "shoegaze", "Gift Song", "Gift Artist"]) {
      expect(json).not.toContain(secret);
    }
  });

  it("returns no card when nothing on it is filled in", () => {
    expect(pickTwinCard(emptyProfile())).toBeNull();
    expect(pickTwinCard(null)).toBeNull();
  });

  it("share code paths never touch the token, ids or contact", () => {
    for (const file of ["components/ShareSearch.tsx", "lib/share.ts", "lib/story.ts"]) {
      expect(src(file)).not.toMatch(/\btoken\b|\.contact\b|user\.id|location\.(href|origin)/);
    }
  });

  it("the matches page hands ShareSearch nothing but the picked twin card", () => {
    const usages = src("app/matches/page.tsx").match(/<ShareSearch[^>]*\/>/g) ?? [];
    expect(usages.length).toBeGreaterThan(0);
    for (const u of usages) {
      const props = [...u.matchAll(/(\w+)=/g)].map((m) => m[1]);
      expect(props.every((p) => p === "twinCard" || p === "variant")).toBe(true);
    }
    expect(src("app/matches/page.tsx")).toMatch(/const twinCard = pickTwinCard\(/);
  });
});
