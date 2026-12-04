/**
 * Public campaign slugs accepted in `/?ref=<slug>`. Anything else is grouped as "other".
 *
 * The slug travels in the URL only, never in a cookie or browser storage: the landing page's links to
 * /find keep it (CampaignLink), and the form sends it with a new card. Someone who comes back days
 * later without the link counts as "direct". The old twin_ref cookie is cleared where it's still set.
 */
export const CAMPAIGNS = ["deftones-fanpage", "share"] as const;

/** The cookie earlier versions set. Only ever deleted now. */
export const OLD_CAMPAIGN_COOKIE = "twin_ref";

const KNOWN: readonly string[] = CAMPAIGNS;

export function normalizeCampaign(raw: unknown): string {
  if (raw == null || raw === "") return "direct";
  if (typeof raw !== "string") return "other";
  const slug = raw.trim().toLowerCase();
  return KNOWN.includes(slug) ? slug : "other";
}

/** `path` with the visit's `?ref=` carried over, if it names a known campaign. */
export function withCampaign(path: string, search: string): string {
  const ref = new URLSearchParams(search).get("ref");
  const campaign = ref ? normalizeCampaign(ref.slice(0, 64)) : "direct";
  return campaign === "direct" || campaign === "other" ? path : `${path}?ref=${encodeURIComponent(campaign)}`;
}
