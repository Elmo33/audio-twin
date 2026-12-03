import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { sql } = await import("@/lib/db");
const { REPORT_LIMIT, reportKey, reportMissingCity } = await import("@/lib/city-report");

const rows = () => sql`SELECT name, country, region, count FROM city_reports ORDER BY name`;

describe("missing city reports", () => {
  beforeAll(async () => {
    await sql`DELETE FROM city_reports`;
    await sql`DELETE FROM rate_limits WHERE key LIKE 'city-report:%'`;
  });
  afterAll(async () => {
    await sql`DELETE FROM city_reports`;
    await sql`DELETE FROM rate_limits WHERE key LIKE 'city-report:%'`;
  });

  it("merges reports of the same place regardless of case, accents and spacing", async () => {
    expect(reportKey("  Monté   GRANDE ")).toBe("monte grande");
    expect(await reportMissingCity({ name: "Monte Grande", country: "Argentina" }, "1.1.1.1")).toBeNull();
    expect(await reportMissingCity({ name: "monte  grande", country: "ARGENTINA", region: "Buenos Aires" }, "1.1.1.2")).toBeNull();
    expect(await rows()).toEqual([{ name: "Monte Grande", country: "Argentina", region: "Buenos Aires", count: 2 }]);
  });

  it("needs a town and a country", async () => {
    expect(await reportMissingCity({ name: "Woodbridge" }, "1.1.1.3")).toBe("invalid");
    expect(await reportMissingCity({ name: " ", country: "Canada" }, "1.1.1.3")).toBe("invalid");
    expect(await reportMissingCity(null, "1.1.1.3")).toBe("invalid");
  });

  it("limits reports per network", async () => {
    for (let i = 0; i < REPORT_LIMIT; i++)
      expect(await reportMissingCity({ name: `Town ${i}`, country: "Canada" }, "2.2.2.2")).toBeNull();
    expect(await reportMissingCity({ name: "One more", country: "Canada" }, "2.2.2.2")).toBe("rate_limited");
    expect(await reportMissingCity({ name: "Elsewhere", country: "Canada" }, "3.3.3.3")).toBeNull();
  });
});
