"use client";

import { useState, useSyncExternalStore } from "react";
import { t } from "@/lib/copy";

/**
 * A short "save your link" strip at the top of /matches. There are no accounts, so the private link is
 * the only way back from another device; the full box further down was easy to miss. Goes away for
 * good once the link has been copied here or in that box (both set the same flag).
 */
export const LINK_SAVED = "private-link-saved";

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
const read = () => {
  try {
    return localStorage.getItem(LINK_SAVED);
  } catch {
    return null;
  }
};
// "unknown" during SSR, so the strip never flashes for people who already saved the link.
const UNKNOWN = "unknown";

export function markLinkSaved() {
  try {
    localStorage.setItem(LINK_SAVED, "1");
  } catch {}
}

export function SaveLinkBanner({ path }: { path: string }) {
  const stored = useSyncExternalStore(subscribe, read, () => UNKNOWN);
  const [done, setDone] = useState(false);
  if (stored !== null) return null;

  async function copy() {
    await navigator.clipboard.writeText(new URL(path, window.location.origin).toString());
    setDone(true);
    // Leave "Copied!" up for a moment, then let the strip go.
    setTimeout(() => {
      markLinkSaved();
      window.dispatchEvent(new StorageEvent("storage", { key: LINK_SAVED }));
    }, 1800);
  }

  const m = t.matches;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[#ff6ad5]/40 bg-[#ff6ad5]/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-bold">{m.saveLinkTitle}</span> {m.saveLinkBody}
      </p>
      <button type="button" onClick={copy} className="btn-primary shrink-0 self-start px-4 py-2 text-sm sm:self-auto">
        <span aria-live="polite">{done ? m.copied : m.copyPrivate}</span>
      </button>
    </div>
  );
}
