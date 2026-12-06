import { MIN_AGE } from "./validate";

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

/**
 * The 1soul partner line: a cross-promotion with no money, like Equals. A plain text link at the very
 * bottom of the matches page, below the Equals box (which keeps its spot). Audio Soul is 1soul's own app
 * with its own sign-up: nothing about the visitor goes to 1soul, and rel="noreferrer" stops the browser
 * telling them the private card URL the click came from. ?ref=audiotwin lets 1soul count sign-ups on
 * their side; we count clicks in total only, as "partner_1soul_click".
 *
 * On by default. Set NEXT_PUBLIC_ONESOUL_PARTNER to "off" in Vercel and redeploy to hide it.
 */
export const ONESOUL_URL = "https://1soul.ai/audio-twin?ref=audiotwin";

export const onesoulOn = () => process.env.NEXT_PUBLIC_ONESOUL_PARTNER !== "off";

/** Youngest age that sees the partner box: the site's own minimum (Equals itself is 13+). */
export const PARTNER_MIN_AGE = MIN_AGE;

/**
 * Whether a card may see the partner box: it ticked 18+, or its own age is PARTNER_MIN_AGE or more.
 * A blank age without the 18+ tick stays hidden.
 */
export const partnerAgeOk = (isAdult: boolean, age: number | null | undefined) =>
  isAdult || (age != null && age >= PARTNER_MIN_AGE);
