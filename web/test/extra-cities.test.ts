import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extraCityId, parseExtraCities } from "../db/extra-cities.mjs";

describe("extra cities", () => {
  it("parses the checked-in list", () => {
    const list = parseExtraCities(readFileSync(new URL("../db/extra-cities.txt", import.meta.url), "utf8"));
    expect(list.length).toBeGreaterThan(0);
    for (const c of list) expect(c.id).toBeLessThan(0);
  });

  it("reads a line, with optional population", () => {
    const [a, b] = parseExtraCities("# note\n\nSão Paulo Sul | br | SP | -23.6, -46.6 | 1,000\nX | CA | | 1, 2\n");
    expect(a).toMatchObject({ name: "São Paulo Sul", ascii_name: "Sao Paulo Sul", country: "BR", region: "SP", population: 1000, lat: -23.6, lon: -46.6 });
    expect(b).toMatchObject({ region: "", population: 0 });
  });

  it("keeps an id when coordinates change, case aside", () => {
    expect(extraCityId("Woodbridge", "CA")).toBe(extraCityId(" woodbridge ", "ca"));
    expect(extraCityId("Woodbridge", "CA")).not.toBe(extraCityId("Woodbridge", "GB"));
  });

  it("rejects bad lines and duplicates", () => {
    expect(() => parseExtraCities("A | Canada | ON | 1, 2")).toThrow(/line 1/);
    expect(() => parseExtraCities("A | CA | ON | 1")).toThrow(/coordinates/);
    expect(() => parseExtraCities("A | CA | ON | 1, 2\na | ca | ON | 3, 4")).toThrow(/line 2.*line 1/);
  });
});
