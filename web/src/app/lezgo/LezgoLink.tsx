"use client";

import { trackEvent } from "@/app/actions";
import { t } from "@/lib/copy";
import { LEZGO_URL } from "@/lib/site";

/** Opens Lezgo and adds one to the day's total of clicks (nothing about who clicked). */
export function LezgoLink() {
  return (
    <a href={LEZGO_URL} onClick={() => void trackEvent("lezgo_click")} className="btn mt-6 bg-black text-lg text-white">
      {t.lezgo.cta}
    </a>
  );
}
