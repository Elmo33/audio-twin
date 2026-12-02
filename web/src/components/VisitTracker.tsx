"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { trackVisit } from "@/app/actions";

/** Counts one landing visit per tab session. Only the `ref` value is sent, never the URL. */
export function VisitTracker() {
  const ref = useSearchParams().get("ref");
  useEffect(() => {
    const key = `twin_visit:${ref ?? ""}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    void trackVisit(ref);
  }, [ref]);
  return null;
}
