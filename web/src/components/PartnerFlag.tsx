"use client";

import { useEffect } from "react";
import { CARD_COOKIE_MAX_AGE, OLD_ADULT_FLAG, PARTNER_FLAG } from "@/lib/session-flag";

/** Keeps PARTNER_FLAG in step with the saved card, so the static landing page knows to show the partner box. */
export function PartnerFlag({ eligible }: { eligible: boolean }) {
  useEffect(() => {
    const secure = location.protocol === "https:" ? "; secure" : "";
    document.cookie = eligible
      ? `${PARTNER_FLAG}=1; max-age=${CARD_COOKIE_MAX_AGE}; path=/; samesite=lax${secure}`
      : `${PARTNER_FLAG}=; max-age=0; path=/; samesite=lax${secure}`;
    document.cookie = `${OLD_ADULT_FLAG}=; max-age=0; path=/; samesite=lax${secure}`;
  }, [eligible]);
  return null;
}
