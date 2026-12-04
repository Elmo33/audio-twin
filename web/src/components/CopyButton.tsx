"use client";

import { useState } from "react";
import { LINK_SAVED, markLinkSaved } from "@/components/SaveLinkBanner";

/** Copies a same-origin path. Used for the private recovery link only, never for public sharing. */
export function CopyButton({
  path,
  label,
  copiedLabel,
  className = "btn-ghost",
}: {
  path: string;
  label: string;
  copiedLabel: string;
  className?: string;
}) {
  const [done, setDone] = useState(false);

  async function go() {
    await navigator.clipboard.writeText(new URL(path, window.location.origin).toString());
    setDone(true);
    // Copying here counts as saved too, so the strip at the top of /matches goes away.
    markLinkSaved();
    window.dispatchEvent(new StorageEvent("storage", { key: LINK_SAVED }));
    setTimeout(() => setDone(false), 1800);
  }

  return (
    <button type="button" onClick={go} className={className}>
      <span aria-live="polite">{done ? copiedLabel : label}</span>
    </button>
  );
}
