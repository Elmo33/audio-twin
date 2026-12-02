import type { Profile } from "./types";
import { SUBMIT_KEY, cleanProfile } from "./validate";

// The /find form's unsaved answers, kept in sessionStorage. Whatever is stored is untrusted: it may
// come from an older version of the form, or have been edited by hand. Restoring a value the form
// can't render would crash the page on every reload until the tab closed, so everything is rebuilt
// field by field and anything unexpected is dropped.

/** Bump when the draft's shape changes, so older drafts are dropped instead of restored. */
export const DRAFT_VERSION = 1;

export type Draft = {
  v: typeof DRAFT_VERSION;
  twin: Profile;
  me: Profile;
  alias: string;
  isAdult: boolean;
  step: number;
  submitKey: string | null;
};

/** The city picker renders name, country and region, so they must be strings, not just present. */
function cleanCity(c: Profile["city"]): Profile["city"] {
  if (!c || typeof c.name !== "string" || typeof c.country !== "string") return null;
  return { id: c.id, name: c.name, country: c.country, region: typeof c.region === "string" ? c.region : null };
}

function cleanDraftProfile(p: unknown): Profile {
  const clean = cleanProfile(p && typeof p === "object" ? (p as Partial<Profile>) : undefined);
  return { ...clean, city: cleanCity(clean.city) };
}

/** A draft that's safe to restore, or null if there's none or it's from another version. */
export function parseDraft(raw: string | null): Draft | null {
  let d: unknown;
  try {
    d = JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  if (o.v !== DRAFT_VERSION) return null;
  return {
    v: DRAFT_VERSION,
    twin: cleanDraftProfile(o.twin),
    me: cleanDraftProfile(o.me),
    alias: typeof o.alias === "string" ? o.alias.slice(0, 32) : "",
    isAdult: o.isAdult === true,
    // Past the last step is handled when rendering, which knows how many steps there are.
    step: Number.isInteger(o.step) && (o.step as number) >= 0 ? (o.step as number) : 0,
    submitKey: typeof o.submitKey === "string" && SUBMIT_KEY.test(o.submitKey) ? o.submitKey : null,
  };
}
