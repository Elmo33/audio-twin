/**
 * The Equals partner box: a cross-promotion, not a paid ad. A plain text-and-link box: no partner
 * scripts, and nothing about the visitor is sent to Equals. Clicks are counted in our own analytics
 * as "partner_equals_click".
 *
 * On by default. Set NEXT_PUBLIC_EQUALS_PARTNER to "off" in Vercel and redeploy to hide it without a
 * code change. Preview it at /dev/partner while running `next dev`.
 */
export const EQUALS_URL = "https://listen.equa.ls/DnWI/j6hdla2s";

export const equalsOn = () => process.env.NEXT_PUBLIC_EQUALS_PARTNER !== "off";

/** Youngest age that sees the partner box. Equals itself is 13+. */
export const PARTNER_MIN_AGE = 16;

/**
 * Whether a card may see the partner box: it ticked 18+, or its own age is PARTNER_MIN_AGE or more.
 * A blank age without the 18+ tick stays hidden. This is separate from contact exchange, which stays 18+.
 */
export const partnerAgeOk = (isAdult: boolean, age: number | null | undefined) =>
  isAdult || (age != null && age >= PARTNER_MIN_AGE);
