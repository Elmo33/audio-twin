"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { t } from "@/lib/copy";

const DISMISSED = "support-card-dismissed";

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
const wasDismissed = () => {
  try {
    return localStorage.getItem(DISMISSED) === "1";
  } catch {
    return false;
  }
};

/** Site-wide footer ask. The matches page has its own SupportCard, so it's hidden there. */
export function FooterSupport() {
  const pathname = usePathname();
  if (pathname.startsWith("/matches")) return null;
  // On the landing page, line up with its cards: max-w-5xl minus the page's px-5 (= 61.5rem),
  // since the footer already adds its own px-5 outside this card.
  const width = pathname === "/" ? "max-w-[61.5rem] p-6 sm:p-8" : "max-w-xl p-5 sm:p-6";
  return (
    <div className={`mx-auto mb-8 rounded-xl bg-elevated text-left ${width}`}>
      <p className="text-lg font-bold text-white">{t.common.supportTitle}</p>
      <p className="mt-2 max-w-2xl text-sm">{t.common.supportBody}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        {t.common.donate.map((d) => (
          <a key={d.url} href={d.url} target="_blank" rel="noopener noreferrer" className="btn-ghost text-sm">
            {d.label}
          </a>
        ))}
      </div>
    </div>
  );
}

export function SupportCard() {
  // Hidden during SSR so it never flashes for people who already dismissed it.
  const dismissedBefore = useSyncExternalStore(subscribe, wasDismissed, () => true);
  const [closed, setClosed] = useState(false);

  if (dismissedBefore || closed) return null;

  function dismiss() {
    setClosed(true);
    try {
      localStorage.setItem(DISMISSED, "1");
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
      <h2 className="text-lg font-bold">{t.common.askTitle}</h2>
      <p className="mt-1 max-w-xl text-sm text-muted">{t.common.askBody}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        {t.common.donate.map((d) => (
          <a key={d.url} href={d.url} target="_blank" rel="noopener noreferrer" className="btn-ghost text-sm">
            {d.label}
          </a>
        ))}
      </div>
    </section>
  );
}
