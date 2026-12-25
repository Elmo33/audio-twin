/** Public production origin. Share links are always built from this, never from the current page URL. */
export const PUBLIC_ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.audiotwinapp.com").replace(/\/+$/, "");

export const PUBLIC_HOST = new URL(PUBLIC_ORIGIN).host;

/**
 * Where the site lived before the custom domain. next.config.ts forwards it to PUBLIC_ORIGIN, except
 * for /migrate, which moves a card saved there (its cookie stays on this host) over to the new one.
 */
export const LEGACY_HOST = "audio-twin.vercel.app";

export const LEGACY_ORIGIN = `https://${LEGACY_HOST}`;

/** The project's X account handle, without the @. The footer link only renders once this is set. */
export const X_HANDLE: string | null = "AudioTwinApp";

export const X_URL = X_HANDLE ? `https://x.com/${X_HANDLE}` : null;

/** The project's Instagram handle, without the @. The footer link only renders once this is set. */
export const INSTAGRAM_HANDLE: string | null = "audiotwin_app";

export const INSTAGRAM_URL = INSTAGRAM_HANDLE ? `https://www.instagram.com/${INSTAGRAM_HANDLE}` : null;

export const REPO_URL = "https://github.com/Elmo33/audio-twin";

/** The maker's next project, linked from /lezgo. Phone apps only: its browser version is just for testing. */
export const LEZGO_IPHONE_URL = "https://apps.apple.com/app/id6847647831";
/** The steps to join the closed test on Google Play. Swap for the store page once the app is public there. */
export const LEZGO_ANDROID_URL = "https://lezgo.es/site/android.html";
