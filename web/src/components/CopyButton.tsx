"use client";

import { useState } from "react";

export function CopyButton({
  path,
  label,
  share,
  className = "btn-ghost",
}: {
  path: string;
  label: string;
  share?: { title: string; text: string };
  className?: string;
}) {
  const [done, setDone] = useState(false);

  async function go() {
    const url = new URL(path, window.location.origin).toString();
    if (share && navigator.share) {
      try {
        await navigator.share({ ...share, url });
        return;
      } catch {
        // user cancelled, fall through to copy
      }
    }
    await navigator.clipboard.writeText(url);
    setDone(true);
    setTimeout(() => setDone(false), 1800);
  }

  return (
    <button type="button" onClick={go} className={className}>
      {done ? "Copied!" : label}
    </button>
  );
}
