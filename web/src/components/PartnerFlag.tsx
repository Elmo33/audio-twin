"use client";

import { useEffect } from "react";
import { OLD_ADULT_FLAG, PARTNER_FLAG } from "@/lib/session-flag";

/** Clears the cookies that used to tell the landing page to show the Equals partner box (removed Dec 2026). */
export function ClearPartnerFlags() {
  useEffect(() => {
    const secure = location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${PARTNER_FLAG}=; max-age=0; path=/; samesite=lax${secure}`;
    document.cookie = `${OLD_ADULT_FLAG}=; max-age=0; path=/; samesite=lax${secure}`;
  }, []);
  return null;
}
