"use client";

import { useState } from "react";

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
    setTimeout(() => setDone(false), 1800);
  }

  return (
    <button type="button" onClick={go} className={className}>
      <span aria-live="polite">{done ? copiedLabel : label}</span>
    </button>
  );
}
