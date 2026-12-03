"use client";

import { useEffect } from "react";
import { ADULT_FLAG } from "@/lib/session-flag";

/** Keeps ADULT_FLAG in step with the saved card, so the static landing page knows to show 18+ boxes. */
export function AdultFlag({ adult }: { adult: boolean }) {
  useEffect(() => {
    const secure = location.protocol === "https:" ? "; secure" : "";
    document.cookie = adult
      ? `${ADULT_FLAG}=1; max-age=${60 * 60 * 24 * 365}; path=/; samesite=lax${secure}`
      : `${ADULT_FLAG}=; max-age=0; path=/; samesite=lax${secure}`;
  }, [adult]);
  return null;
}
