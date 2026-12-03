import { describe, expect, it } from "vitest";
import { cityKeys } from "../db/city-key.mjs";
import { cityQuery, searchShards, type Entry, type Shard } from "@/lib/cities";

// [id, name, country, region, population, main keys, alternate keys]
const vienna: Entry = [1, "Vienna", "AT", "Vienna", 1_900_000, ["vienna"], ["vienne"]];
const vientiane: Entry = [2, "Vientiane", "LA", null, 900_000, ["vientiane"], []];
const vie: Entry = [3, "Vie", "FR", null, 10, ["vie"], []];
const wien: Entry = [4, "Wien Town", "US", null, 50, ["wien town"], ["vienna-alt"]];

// "vi" splits with "vie" inlined; "x" groups the tiny "xa" list.
const xanadu: Entry = [5, "Xanadu", "MN", null, 1, ["xanadu"], []];
const shards: Record<string, Shard> = {
  vi: { t: [{ id: 1, name: "Vienna", country: "AT", region: "Vienna" }], s: 1, c: { vie: [vienna, vientiane, vie, wien] } },
  x: { c: { xa: [xanadu] } },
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

  it("finds tiny lists in their first character's group", async () => {
    expect((await searchShards("xan", load)).map((c) => c.id)).toEqual([5]);
    expect(await searchShards("xo", load)).toEqual([]);
  });

  it("finds nothing for a prefix no shard covers", async () => {
    expect(await searchShards("xy", load)).toEqual([]);
  });

  it("normalises typed text the way the shards are keyed", () => {
    expect(cityQuery("  London, England")).toBe("london");
    expect(cityQuery("St.John's")).toBe("st johns");
    expect(cityQuery("Saint -maur -des-fossés")).toBe("saint maur des fosses");
    expect(cityQuery("S-hertogenbosch")).toBe("s hertogenbosch");
  });
});

describe("city keys", () => {
  // Every query from the reports that missed only on punctuation or "St"/"Saint" finds its city's keys.
  const finds = (typed: string, name: string) => cityKeys(name).includes(cityQuery(typed));

  it("ignores dots, hyphens and apostrophes", () => {
    expect(finds("St.John's", "St. John's")).toBe(true);
    expect(finds("St. Johns", "St. John's")).toBe(true);
    expect(finds("Saint Denis", "Saint-Denis")).toBe(true);
    expect(finds("Clermont Ferrand", "Clermont-Ferrand")).toBe(true);
    expect(finds("S-hertogenbosch", "'s-Hertogenbosch")).toBe(true);
    expect(finds("St.louis", "St. Louis")).toBe(true);
  });

  it("ignores accents, however they're typed", () => {
    expect(finds("Zurich", "Zürich")).toBe(true);
    expect(finds("Zürich", "Zürich")).toBe(true);
    expect(finds("Zu\u0308rich", "Zürich")).toBe(true); // typed with a combining mark
    expect(finds("Dusseldorf", "Düsseldorf")).toBe(true);
    expect(finds("Malmo", "Malmö")).toBe(true);
    expect(finds("Lodz", "Łódź")).toBe(true);
    expect(finds("Bogota", "Bogotá")).toBe(true);
    expect(finds("Strasse", "Straße")).toBe(true);
    expect(finds("Iasi", "Iași")).toBe(true);
  });

  it("keeps marks that are part of other scripts", () => {
    expect(cityKeys("दिल्ली")).toEqual(["दिल्ली"]);
  });

  it("treats St and Saint as the same word, either way round", () => {
    expect(finds("St Paul", "Saint Paul")).toBe(true);
    expect(finds("Saint Louis", "St. Louis")).toBe(true);
    expect(finds("St simons island", "Saint Simons Island")).toBe(true);
    expect(finds("Ste Foy", "Sainte-Foy")).toBe(true);
  });

  it("keeps the long spelling searchable while it's being typed", () => {
    expect(cityKeys("St. Louis").some((k) => k.startsWith(cityQuery("sain")))).toBe(true);
  });

  it("leaves ordinary names alone", () => {
    expect(cityKeys("Stockholm")).toEqual(["stockholm"]);
    expect(cityKeys("Xi’an")).toEqual(["xian"]);
  });
});
