/**
 * The Equals partner box. A plain image-and-link: no partner scripts, and nothing about the visitor
 * is sent to Equals. Clicks are counted in our own analytics as "partner_equals_click".
 *
 * NEXT_PUBLIC_EQUALS_PARTNER picks the version: "big" (with app screenshots), "minimal", or "off".
 * Unset means "big". Compare both side by side at /dev/partner while running `next dev`.
 */
export const EQUALS_URL = "https://listen.equa.ls/DnWI/j6hdla2s";

export type PartnerVariant = "minimal" | "big";

export function equalsVariant(): PartnerVariant | null {
  const v = process.env.NEXT_PUBLIC_EQUALS_PARTNER;
  if (v === "off") return null;
  return v === "minimal" ? "minimal" : "big";
}
