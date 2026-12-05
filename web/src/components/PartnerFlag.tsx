"use client";

import { useEffect } from "react";
import { OLD_ADULT_FLAG, PARTNER_FLAG } from "@/lib/session-flag";

/** Keeps PARTNER_FLAG in step with the saved card, so the static landing page knows to show the partner box. */
export function PartnerFlag({ eligible, maxAge }: { eligible: boolean; maxAge: number }) {
  useEffect(() => {
    const secure = location.protocol === "https:" ? "; secure" : "";
    document.cookie = eligible
      ? `${PARTNER_FLAG}=1; max-age=${maxAge}; path=/; samesite=lax${secure}`
      : `${PARTNER_FLAG}=; max-age=0; path=/; samesite=lax${secure}`;
    document.cookie = `${OLD_ADULT_FLAG}=; max-age=0; path=/; samesite=lax${secure}`;
  }, [eligible, maxAge]);
  return null;
}
