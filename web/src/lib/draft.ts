import { emptyProfile, type City, type Profile } from "./types";

export const DRAFT_KEY = "audio_twin_draft_v1";

export type FormDraft = {
  twin: Profile;
  me: Profile;
  alias: string;
  contact: string;
  isAdult: boolean;
  step: number;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function parseCity(v: unknown): City | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Partial<City>;
  if (typeof c.id !== "number" || !Number.isInteger(c.id)) return null;
  if (typeof c.name !== "string" || typeof c.country !== "string") return null;
  return {
    id: c.id,
    name: c.name,
    country: c.country,
    ...(typeof c.region === "string" || c.region === null ? { region: c.region } : {}),
  };
}

export function isDraftEmpty(draft: FormDraft): boolean {
  if (draft.step >= 0 || draft.alias || draft.contact || draft.isAdult) return false;
  return (
    Object.values(draft.twin).every((v) => v == null) &&
    Object.values(draft.me).every((v) => v == null)
  );
}

export function parseDraft(raw: string | null, maxStep = 4): FormDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<FormDraft> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.twin !== "object" || !parsed.twin || typeof parsed.me !== "object" || !parsed.me) return null;
    const step =
      typeof parsed.step === "number" && Number.isInteger(parsed.step)
        ? Math.max(-1, Math.min(maxStep, parsed.step))
        : 0;
    return {
      twin: { ...emptyProfile(), ...parsed.twin, city: parseCity(parsed.twin.city) },
      me: { ...emptyProfile(), ...parsed.me, city: parseCity(parsed.me.city) },
      alias: typeof parsed.alias === "string" ? parsed.alias : "",
      contact: typeof parsed.contact === "string" ? parsed.contact : "",
      isAdult: parsed.isAdult === true,
      step,
    };
  } catch {
    return null;
  }
}

export function loadDraft(storage: StorageLike | null | undefined, maxStep = 4): FormDraft | null {
  if (!storage) return null;
  try {
    return parseDraft(storage.getItem(DRAFT_KEY), maxStep);
  } catch {
    return null;
  }
}

export function saveDraft(storage: StorageLike | null | undefined, draft: FormDraft): void {
  if (!storage) return;
  try {
    storage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore quota or private-mode storage errors.
  }
}

export function clearDraft(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(DRAFT_KEY);
  } catch {
    // Ignore storage errors.
  }
}
