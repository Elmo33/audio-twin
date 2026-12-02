import type { Metadata } from "next";

/** Only the production deployment may be indexed; previews and local builds stay out of search. */
export const INDEXABLE = process.env.VERCEL_ENV === "production";

export const NOINDEX: Metadata["robots"] = { index: false, follow: false };

export const HOME_TITLE = "Spotify Wrapped Audio Twin Finder | Audio Twin";
export const HOME_DESCRIPTION =
  "Looking for the listener on your Spotify Wrapped Audio Twin card? Enter your card’s clues. If your twin joins too, you can both confirm the match.";
