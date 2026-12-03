import "server-only";
import { sql } from "@/lib/db";
import { hashToken, rateLimited } from "@/lib/data";
import { ipBucket } from "@/lib/ip";
import { cleanString } from "@/lib/validate";

// Reports per network per hour. Enough for a family on one wifi; stops one machine filling the table.
export const REPORT_LIMIT = 10;
const REPORT_WINDOW_SEC = 3_600;

/** How reports of the same place are merged: case, accents and spacing don't matter. */
export const reportKey = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export type CityReportError = "invalid" | "rate_limited";

/** Records a place someone couldn't find in the picker. Returns an error, or null once it's counted. */
export async function reportMissingCity(input: unknown, ip: string): Promise<CityReportError | null> {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const name = cleanString(r.name, 80);
  const country = cleanString(r.country, 60);
  const region = cleanString(r.region, 80);
  if (!name || !country || reportKey(name).length < 2 || reportKey(country).length < 2) return "invalid";

  if (await rateLimited(sql, `city-report:${hashToken(ipBucket(ip))}`, REPORT_LIMIT, REPORT_WINDOW_SEC))
    return "rate_limited";

  await sql`
    INSERT INTO city_reports (name_key, country_key, name, country, region)
    VALUES (${reportKey(name)}, ${reportKey(country)}, ${name}, ${country}, ${region})
    ON CONFLICT (name_key, country_key) DO UPDATE SET
      count = city_reports.count + 1,
      last_at = now(),
      region = coalesce(city_reports.region, EXCLUDED.region)`;
  return null;
}
