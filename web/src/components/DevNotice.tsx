"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { t } from "@/lib/copy";

/**
 * A thin strip above the header: the site is new and changes daily, so a different score, label or
 * layout from last visit is expected. Dismissed per browser. Bump NOTICE_KEY's version to show it to
 * everyone again (say, after a big change to matching).
 */
const NOTICE_KEY = "dev-notice-dismissed-v1";

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
const read = () => {
  try {
    return localStorage.getItem(NOTICE_KEY);
  } catch {
    return null;
  }
};
// Treated as dismissed during SSR, so it never flashes for people who already closed it.
const UNKNOWN = "unknown";

export function DevNotice() {
  const stored = useSyncExternalStore(subscribe, read, () => UNKNOWN);
  if (stored !== null) return null;

  function dismiss() {
    try {
      localStorage.setItem(NOTICE_KEY, "1");
    } catch {}
    window.dispatchEvent(new StorageEvent("storage", { key: NOTICE_KEY }));
  }

  const c = t.common.devNotice;
  return (
    <div role="status" className="border-b border-white/10 bg-[#2a2140] text-sm">
      <div className="mx-auto flex max-w-5xl items-start gap-3 px-4 py-2 sm:items-center sm:px-10">
        <p className="min-w-0 flex-1 text-white/90">
          <span aria-hidden>🚧 </span>
          <span className="font-bold">{c.title}</span> {c.body}{" "}
          <Link href="/report?kind=bug" className="whitespace-nowrap underline underline-offset-2 hover:text-white">
            {c.report}
          </Link>
        </p>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t.common.dismiss}
          className="-m-1 shrink-0 rounded p-1 text-lg leading-none text-white/70 hover:text-white"
        >
          ×
        </button>
      </div>
    </div>
  );
}
