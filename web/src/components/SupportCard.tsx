"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { t } from "@/lib/copy";

/**
 * Holds "n:<twins>": how many twins the person had when they closed the card. It comes back once they
 * have more, which is when the site has just done something for them. The old value "1" (closed before
 * this existed) is rewritten to the current count on the next visit, so it doesn't pop back right away.
 */
const DISMISSED = "support-card-dismissed";

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
const readDismissed = () => {
  try {
    return localStorage.getItem(DISMISSED);
  } catch {
    return null;
  }
};
// "unknown" during SSR, so the card never flashes for people who already closed it.
const UNKNOWN = "unknown";

function DonateButtons() {
  const d = t.common.donate;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <a href={d.kofi.url} target="_blank" rel="noopener noreferrer" className="btn-primary text-sm">
        {d.kofi.label}
      </a>
      <a href={d.paypal.url} target="_blank" rel="noopener noreferrer" className="btn-ghost text-sm">
        {d.paypal.label}
      </a>
      <a
        href={d.github.url}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded text-sm text-muted underline underline-offset-2 hover:text-white"
      >
        {d.github.label}
      </a>
    </div>
  );
}

/** Site-wide footer ask. The matches page has its own SupportCard, so it's hidden there. */
export function FooterSupport() {
  const pathname = usePathname();
  // /matches has its own card. /find gets none: a green donate button under the form's green Next
  // pulls people out of the form mid-way.
  if (pathname.startsWith("/matches") || pathname.startsWith("/find")) return null;
  // On the landing page, line up with its cards: max-w-5xl minus the page's px-5 (= 61.5rem),
  // since the footer already adds its own px-5 outside this card.
  const width = pathname === "/" ? "max-w-[61.5rem] p-6 sm:p-8" : "max-w-xl p-5 sm:p-6";
  return (
    <div className={`mx-auto mb-8 rounded-xl bg-elevated text-left ${width}`}>
      <p className="text-lg font-bold text-white">{t.common.supportTitle}</p>
      <p className="mt-2 max-w-2xl text-sm">{t.common.supportBody}</p>
      <DonateButtons />
    </div>
  );
}

/** The matches page's card. `twins`: how many twins (perfect or not) the person has right now. */
export function SupportCard({ twins }: { twins: number }) {
  const stored = useSyncExternalStore(subscribe, readDismissed, () => UNKNOWN);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (stored === "1") {
      try {
        localStorage.setItem(DISMISSED, `n:${twins}`);
      } catch {}
    }
  }, [stored, twins]);

  const dismissedAt = stored?.startsWith("n:") ? Number(stored.slice(2)) : null;
  const hidden =
    stored === UNKNOWN || stored === "1" || closed || (dismissedAt !== null && !(twins > dismissedAt));
  if (hidden) return null;

  function dismiss() {
    setClosed(true);
    try {
      localStorage.setItem(DISMISSED, `n:${twins}`);
    } catch {}
  }

  return (
    <section className="relative rounded-xl border border-[#ff6ad5]/40 bg-elevated p-5 pr-12 sm:p-6 sm:pr-14">
      <button
        type="button"
        onClick={dismiss}
        aria-label={t.common.dismiss}
        className="absolute right-3 top-3 rounded px-2 text-xl leading-none text-muted hover:text-white"
      >
        ×
      </button>
      <h2 className="text-lg font-bold">{t.common.supportTitle}</h2>
      <p className="mt-1 max-w-xl text-sm text-muted">{t.common.supportBody}</p>
      <DonateButtons />
    </section>
  );
}

/** One quiet line after a match is confirmed both ways: the moment the site has just helped. */
export function ThanksLine() {
  return (
    <p className="text-sm text-muted">
      {t.common.thanksLine}{" "}
      <a
        href={t.common.donate.kofi.url}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded font-bold text-white underline underline-offset-2 hover:text-accent"
      >
        {t.common.thanksLink}
      </a>
    </p>
  );
}
