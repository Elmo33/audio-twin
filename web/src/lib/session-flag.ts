/**
 * Set next to the httpOnly session cookie, and readable by the page, so the static /find only asks
 * the server for the saved card when there is one. It grants nothing: the session cookie does.
 */
export const SESSION_FLAG = "twin_has_card";

/**
 * Set by the matches page when the saved card is marked 18+, so the static landing page can show the
 * partner box only to adults. Like SESSION_FLAG it grants nothing; it only hides or shows a box.
 */
export const ADULT_FLAG = "twin_adult";
