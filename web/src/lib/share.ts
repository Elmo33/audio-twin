import { fmt, type Dict } from "./copy";
import { PUBLIC_HOST, PUBLIC_ORIGIN } from "./site";
import type { ListenTime, Profile, StarSign } from "./types";

/**
 * The basic clues from the twin's Wrapped card: they describe the stranger, never the person sharing.
 * The "How you're connected" screen (songs, artists, plays, genre) is deliberately left out: it's the
 * strongest matching signal, so keeping it off posters means a copied poster can't fake a twin match.
 */
export type TwinCardSummary = {
  city: string | null;
  age: number | null;
  star_sign: string | null;
  listens: string | null;
  joined_year: number | null;
};

/** The only way a profile reaches the share code. Picks fields by name, so new profile fields stay out. */
export function pickTwinCard(p: Profile | null | undefined): TwinCardSummary | null {
  if (!p) return null;
  const card: TwinCardSummary = {
    city: p.city?.name?.trim() || null,
    age: p.age ?? null,
    star_sign: p.star_sign ?? null,
    listens: p.listens ?? null,
    joined_year: p.joined_year ?? null,
  };
  return Object.values(card).some((v) => v != null) ? card : null;
}

/**
 * Everything that leaves the device when sharing. The only user-derived input is the twin-card summary,
 * and only when the user leaves it switched on. Never pass tokens, ids, contacts or connection clues here.
 */
export type SharePayload = {
  text: string;
  url: string;
  story: {
    message: string;
    cityCaption: string | null;
    city: string | null;
    /** age · sign · listening time · join year, already translated */
    facts: string | null;
    findAt: string;
    host: string;
  };
};

/** Fixed campaign slug for every shared link, so visits from shares can be counted. Never user-derived. */
export const SHARE_REF = "share";

/** Public homepage on the configured production origin. Never derived from the current page URL. */
export const shareUrl = () => `${PUBLIC_ORIGIN}/?ref=${SHARE_REF}`;

/** "24 · Libra · Late night listener · Joined 2019", or null when the card has none of them. */
export function cardFacts(t: Dict, card: TwinCardSummary | null): string | null {
  if (!card) return null;
  const parts = [
    card.age != null ? String(card.age) : null,
    card.star_sign ? (t.options.signs[card.star_sign as StarSign] ?? card.star_sign) : null,
    card.listens ? fmt(t.share.listensFact, { time: t.options.listens[card.listens as ListenTime] ?? card.listens }) : null,
    card.joined_year != null ? fmt(t.share.joinedFact, { year: card.joined_year }) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function buildSharePayload(t: Dict, card: TwinCardSummary | null): SharePayload {
  const city = card?.city?.trim() || null;
  const facts = cardFacts(t, card);
  const cardLine = [city ? fmt(t.share.nearCity, { city }) : null, facts].filter(Boolean).join(" · ");
  return {
    text: cardLine ? `${t.share.message} ${fmt(t.share.cardLine, { card: cardLine })}` : t.share.message,
    url: shareUrl(),
    story: {
      message: t.share.message,
      cityCaption: city || facts ? t.share.cardCaption : null,
      city,
      facts,
      findAt: t.share.findAt,
      host: PUBLIC_HOST,
    },
  };
}
