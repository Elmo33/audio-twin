/** Public production origin. Share links are always built from this, never from the current page URL. */
export const PUBLIC_ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://audio-twin.vercel.app").replace(/\/+$/, "");

export const PUBLIC_HOST = new URL(PUBLIC_ORIGIN).host;
