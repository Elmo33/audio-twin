import { describe, expect, it } from "vitest";
import { cityQuery, searchShards, type Entry, type Shard } from "@/lib/cities";

// [id, name, country, region, population, main keys, alternate keys]
const vienna: Entry = [1, "Vienna", "AT", "Vienna", 1_900_000, ["vienna"], ["vienne"]];
const vientiane: Entry = [2, "Vientiane", "LA", null, 900_000, ["vientiane"], []];
const vie: Entry = [3, "Vie", "FR", null, 10, ["vie"], []];
const wien: Entry = [4, "Wien Town", "US", null, 50, ["wien town"], ["vienna-alt"]];

// "v" splits; "vi" splits with "vie" inlined; "vien" has its own leaf.
const shards: Record<string, Shard> = {
  v: { t: [], s: 1 },
  vi: { t: [{ id: 1, name: "Vienna", country: "AT", region: "Vienna" }], s: 1, c: { vie: [vienna, vientiane, vie, wien] } },
};
const load = async (p: string) => shards[p] ?? null;

describe("city search over static shards", () => {
  it("needs two characters", async () => {
    expect(await searchShards("v", load)).toEqual([]);
  });

  it("answers an exact split prefix from its precomputed top list", async () => {
    expect((await searchShards("vi", load)).map((c) => c.id)).toEqual([1]);
  });

  it("puts an exact name first, then orders by population", async () => {
    expect((await searchShards("vie", load)).map((c) => c.id)).toEqual([3, 1, 2, 4]);
  });

  it("matches alternate names from three characters on", async () => {
    expect((await searchShards("vienne", load)).map((c) => c.id)).toEqual([1]);
    expect((await searchShards("vienna", load)).map((c) => c.id)).toEqual([1, 4]);
  });

  it("finds nothing for a prefix no shard covers", async () => {
    expect(await searchShards("xy", load)).toEqual([]);
  });

  it("normalises typed text the way the shards are keyed", () => {
    expect(cityQuery("  London, England")).toBe("london");
  });
});
