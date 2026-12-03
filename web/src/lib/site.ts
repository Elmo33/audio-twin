/** Public production origin. Share links are always built from this, never from the current page URL. */
export const PUBLIC_ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://audio-twin.vercel.app").replace(/\/+$/, "");

export const PUBLIC_HOST = new URL(PUBLIC_ORIGIN).host;

/** The project's X account handle, without the @. The footer link only renders once this is set. */
export const X_HANDLE: string | null = "AudioTwinApp";

export const X_URL = X_HANDLE ? `https://x.com/${X_HANDLE}` : null;

/** The project's Instagram handle, without the @. The footer link only renders once this is set. */
export const INSTAGRAM_HANDLE: string | null = "audiotwin_app";

export const INSTAGRAM_URL = INSTAGRAM_HANDLE ? `https://www.instagram.com/${INSTAGRAM_HANDLE}` : null;

export const REPO_URL = "https://github.com/Elmo33/audio-twin";
