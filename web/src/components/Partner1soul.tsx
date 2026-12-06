"use client";

import { trackEvent } from "@/app/actions";
import { t } from "@/lib/copy";
import { ONESOUL_URL } from "@/lib/partners";

const p = t.partner1soul;

function onClick() {
  void trackEvent("partner_1soul_click");
}

/**
 * The 1soul partner line: plain text and a text link, no button styling, images or scripts.
 * Render it only when partnerAgeOk says the card is 18+, and below the Equals box, never above it.
 */
export function Partner1soul() {
  return (
    <aside aria-labelledby="partner-1soul" className="border-t border-white/10 pt-5 text-center text-sm">
      <p className="text-[11px] font-bold uppercase tracking-wider text-muted">{p.label}</p>
      <p id="partner-1soul" className="mt-2 font-bold text-white">
        {p.title}
      </p>
      <p className="mx-auto mt-1 max-w-md text-muted">{p.body}</p>
      <a
        href={ONESOUL_URL}
        target="_blank"
        rel="sponsored noopener noreferrer"
        referrerPolicy="no-referrer"
        onClick={onClick}
        className="mt-2 inline-block rounded font-bold text-white underline hover:text-accent"
      >
        {p.cta} <span aria-hidden>↗</span>
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </aside>
  );
}
