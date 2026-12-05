/**
 * Set next to the httpOnly session cookie, and readable by the page, so the static /find only asks
 * the server for the saved card when there is one. It grants nothing: the session cookie does.
 */
export const SESSION_FLAG = "twin_has_card";

/**
 * Set by the matches page when the saved card is old enough for the partner box (see partnerAgeOk),
 * so the static landing page can show it. Like SESSION_FLAG it grants nothing; it only hides or shows
 * a box.
 */
export const PARTNER_FLAG = "twin_partner";

/** The old 18+-only version of PARTNER_FLAG. No longer read; cleared when the matches page loads. */
export const OLD_ADULT_FLAG = "twin_adult";

/**
 * Set by the logged-out matches page just before it checks the old audio-twin.vercel.app address for
 * a card saved there (see lib/legacy-hop.ts), so that check runs once per browser. Grants nothing.
 */
export const LEGACY_CHECKED = "twin_legacy_checked";

const DAY = 60 * 60 * 24;
/**
 * How long the sign-in cookie and the flags about a card last, in seconds, by the card's privacy policy
 * (users.policy, see lib/policy.ts). v1: as long as the card itself can live (60 days after it's made),
 * so no cookie outlives what it points to. v2: a year from the last sign-in or save.
 */
export const cardCookieMaxAge = (policy: 1 | 2) => (policy === 2 ? 365 * DAY : 60 * DAY);
