"use client";

import Link from "next/link";
import { useActionState, useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { goBackTo60, keepMyCard, type KeepState } from "@/app/actions";
import { t } from "@/lib/copy";

// "Not now" hides the banner in this browser for a week.
const LATER_KEY = "keep-card-later";
const LATER_MS = 7 * 24 * 60 * 60 * 1000;
const DONE_MS = 6000;

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
const readLater = () => {
  try {
    return Number(localStorage.getItem(LATER_KEY) ?? 0);
  } catch {
    return 0;
  }
};

/**
 * "Keep looking for my twin" on the matches page, for cards made under the original 60-day policy
 * (lib/policy.ts). One tap moves the card to the current policy; the small print is what makes that tap
 * informed consent, so it always shows with the button. Afterwards a one-line "Card kept · Undo" that
 * fades. Rendered for every card at the same place, so that line survives the page refreshing under it.
 */
export function KeepCard({ policy }: { policy: 1 | 2 }) {
  const k = t.keep;
  const [state, keep, keeping] = useActionState<KeepState, FormData>(keepMyCard, null);
  const [undoing, startUndo] = useTransition();
  const [doneShown, setDoneShown] = useState(true);
  // Server render and first paint: hidden (as if "Not now" was just tapped), so a dismissed banner never flashes.
  const later = useSyncExternalStore(subscribe, readLater, () => Infinity);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    if (!state?.kept) return;
    const id = setTimeout(() => setDoneShown(false), DONE_MS);
    return () => clearTimeout(id);
  }, [state]);

  if (state?.kept && policy === 2) {
    if (!doneShown) return null;
    return (
      <p role="status" className="flex items-center gap-2 rounded-lg bg-accent/10 px-4 py-2 text-sm">
        <span aria-hidden className="text-accent">✓</span>
        {k.done} ·
        <button
          type="button"
          className="rounded font-bold underline"
          disabled={undoing}
          onClick={() => startUndo(() => goBackTo60())}
        >
          {k.undo}
        </button>
      </p>
    );
  }
  if (policy !== 1 || now - later < LATER_MS) return null;

  return (
    <section className="rounded-xl border border-accent/60 bg-accent/10 p-4 sm:p-5">
      <p className="font-bold">{k.title}</p>
      <form action={keep} className="mt-3">
        <button className="btn-primary w-full sm:w-auto" disabled={keeping}>
          {keeping ? k.saving : k.button}
        </button>
      </form>
      <p className="mt-3 text-xs text-muted">
        {k.finePrint}{" "}
        <Link href="/privacy" target="_blank" prefetch={false} className="underline">
          {k.privacy}
        </Link>
      </p>
      {state?.error && <p role="alert" className="mt-2 text-sm text-[#ff8a8a]">{k.failed}</p>}
      <button
        type="button"
        className="mt-2 rounded text-sm text-muted hover:text-white"
        onClick={() => {
          try {
            localStorage.setItem(LATER_KEY, String(Date.now()));
          } catch {}
          window.dispatchEvent(new StorageEvent("storage"));
        }}
      >
        {k.notNow}
      </button>
    </section>
  );
}
