"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { ClientEvent } from "@/lib/analytics";
import { t } from "@/lib/copy";
import { LEZGO_ANDROID_URL, LEZGO_IPHONE_URL } from "@/lib/site";

/** Adds one to the day's total (nothing about who). */
const count = (event: ClientEvent) => void navigator.sendBeacon(`/api/count?event=${event}`);

/** The home page's "Help me test Lezgo". */
export function HelpLink() {
  return (
    <Link href="/lezgo" onClick={() => count("lezgo_help_click")} className="btn mt-6 bg-black text-lg text-white hover:bg-black/80">
      {t.landing.helpCta}
    </Link>
  );
}

/** One button per phone. They sit at the end of /lezgo, so seeing them also counts as having read the page. */
export function LezgoLinks() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      seen.disconnect();
      count("lezgo_read");
    });
    if (ref.current) seen.observe(ref.current);
    return () => seen.disconnect();
  }, []);
  return (
    <div ref={ref} className="mt-6 flex flex-col gap-3 sm:flex-row">
      <a href={LEZGO_IPHONE_URL} onClick={() => count("lezgo_iphone_click")} className="btn bg-black text-lg text-white hover:bg-black/80">
        {t.lezgo.iphone}
      </a>
      <a href={LEZGO_ANDROID_URL} onClick={() => count("lezgo_android_click")} className="btn bg-black text-lg text-white hover:bg-black/80">
        {t.lezgo.android}
      </a>
    </div>
  );
}
