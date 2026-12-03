/**
 * The Equals partner box: a cross-promotion, not a paid ad. A plain text-and-link box: no partner
 * scripts, and nothing about the visitor is sent to Equals. Clicks are counted in our own analytics
 * as "partner_equals_click".
 *
 * Off unless NEXT_PUBLIC_EQUALS_PARTNER is "on", so it can be switched on and off in Vercel without a
 * code change. Preview it at /dev/partner while running `next dev`.
 */
export const EQUALS_URL = "https://listen.equa.ls/DnWI/j6hdla2s";

export const equalsOn = () => process.env.NEXT_PUBLIC_EQUALS_PARTNER === "on";
