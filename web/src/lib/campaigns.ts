/** Public campaign slugs accepted in `/?ref=<slug>`. Anything else is grouped as "other". */
export const CAMPAIGNS = ["deftones-fanpage", "share"] as const;

export const CAMPAIGN_COOKIE = "twin_ref";

const KNOWN: readonly string[] = CAMPAIGNS;

export function normalizeCampaign(raw: unknown): string {
  if (raw == null || raw === "") return "direct";
  if (typeof raw !== "string") return "other";
  const slug = raw.trim().toLowerCase();
  return KNOWN.includes(slug) ? slug : "other";
}

/** Cookie values are re-validated because the client can edit them. */
export function campaignFromCookie(value: string | undefined): string {
  if (value === "other") return "other";
  return value && KNOWN.includes(value) ? value : "direct";
}
