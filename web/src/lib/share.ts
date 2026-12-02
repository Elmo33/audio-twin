import { fmt, type Dict } from "./copy";
import { PUBLIC_HOST, PUBLIC_ORIGIN } from "./site";

/**
 * Everything that leaves the device when sharing. The only user-derived input is the twin-card city,
 * and only when the user opts in. Never pass tokens, ids, contacts, ages or matching clues here.
 */
export type SharePayload = {
  text: string;
  url: string;
  story: { message: string; cityCaption: string | null; city: string | null; findAt: string; host: string };
};

/** Public homepage on the configured production origin. Never derived from the current page URL. */
export const shareUrl = () => `${PUBLIC_ORIGIN}/`;

export function buildSharePayload(t: Dict, twinCardCity: string | null): SharePayload {
  const city = twinCardCity?.trim() || null;
  return {
    text: city ? `${t.share.message} ${fmt(t.share.cityLine, { city })}` : t.share.message,
    url: shareUrl(),
    story: {
      message: t.share.message,
      cityCaption: city ? t.share.cityCaption : null,
      city,
      findAt: t.share.findAt,
      host: PUBLIC_HOST,
    },
  };
}
