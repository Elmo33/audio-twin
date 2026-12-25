"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { ClientEvent } from "@/lib/analytics";
import { t } from "@/lib/copy";
import { LEZGO_URL } from "@/lib/site";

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

/** Opens Lezgo. The button sits at the end of /lezgo, so seeing it also counts as having read the page. */
export function LezgoLink() {
  const ref = useRef<HTMLAnchorElement>(null);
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
    <a ref={ref} href={LEZGO_URL} onClick={() => count("lezgo_click")} className="btn mt-6 bg-black text-lg text-white">
      {t.lezgo.cta}
    </a>
  );
}
