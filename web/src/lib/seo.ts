import type { Metadata } from "next";
import shareImage from "@/app/opengraph-image.jpg";

/** Only the production deployment may be indexed; previews and local builds stay out of search. */
export const INDEXABLE = process.env.VERCEL_ENV === "production";

export const NOINDEX: Metadata["robots"] = { index: false, follow: false };

export const SITE_NAME = "Audio Twin";

export const HOME_TITLE = "Find Your Spotify Audio Twin – Wrapped 2026 Audio Twin Finder";
export const HOME_DESCRIPTION =
  "Looking for the listener on your Spotify Wrapped Audio Twin card? Enter your card’s clues. If your twin joins too, you can both confirm the match.";

// Imported so the URL changes with the file and link previews don't keep a stale image.
// Keep the alt text in step with app/opengraph-image.alt.txt.
const SHARE_IMAGE = { url: shareImage.src, width: shareImage.width, height: shareImage.height, alt: "Find your Wrapped 2026 Audio Twin" };

/**
 * Canonical URL and link-preview tags for a public page. A page that sets `openGraph` replaces the
 * layout's whole object, preview image included, so the image is repeated here.
 */
export function publicPage(path: string, title: string, description: string, type: "website" | "article" = "website"): Metadata {
  return {
    description,
    alternates: { canonical: path },
    openGraph: { url: path, title, description, siteName: SITE_NAME, type, images: [SHARE_IMAGE] },
  };
}
