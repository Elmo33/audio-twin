"use client";

import { useActionState, useSyncExternalStore } from "react";
import { setMatchEmails, type NotifyState } from "@/app/actions";
import { fmt, t } from "@/lib/copy";

// Set by the card form when its save went through but match emails weren't turned on (the network's
// daily limit), so this box can say why after the redirect. Cleared on the box's next save.
const LIMITED_KEY = "notify-limited";

export function markNotifyLimited() {
  try {
    sessionStorage.setItem(LIMITED_KEY, "1");
  } catch {}
}

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
const readLimited = () => {
  try {
    return sessionStorage.getItem(LIMITED_KEY) === "1";
  } catch {
    return false;
  }
};

/**
 * On the matches page: turn match emails on, or see where they go and stop them. `current` is the
 * saved address, and `once` is set when it came from the one-off email rather than the person.
 */
export function NotifyBox({
  current,
  once,
  policy,
  news,
  title,
}: {
  /** replaces the box's heading where it stands alone (the match page), away from the "come back" text */
  title?: string;
  current: string | null;
  once: boolean;
  /** the card's privacy policy (lib/policy.ts): v2 gets the news emails tick and the v2 wording */
  policy: 1 | 2;
  news: boolean;
}) {
  const [state, run, pending] = useActionState<NotifyState, FormData>(setMatchEmails, null);
  const limitedOnSave = useSyncExternalStore(subscribe, readLimited, () => false);
  const n = t.notify;
  const error =
    state?.error === "invalid"
      ? n.invalid
      : state?.error === "failed"
        ? n.failed
        : state?.error === "limited" || (!state && limitedOnSave)
          ? n.limited
          : null;
  const action = (form: FormData) => {
    try {
      sessionStorage.removeItem(LIMITED_KEY);
    } catch {}
    run(form);
  };

  if (current && !once) {
    return (
      <div className="mt-4 rounded-lg bg-black/25 p-4">
        <p className="text-sm">{fmt(n.boxOn, { email: current })}</p>
        <form action={action} className="mt-3">
          <input type="hidden" name="stop" value="1" />
          <button className="btn-ghost px-4 py-1.5 text-sm" disabled={pending}>
            {pending ? n.saving : n.stop}
          </button>
        </form>
        {policy === 2 && (
          <form action={action} className="mt-3 text-sm text-muted">
            <input type="hidden" name="newsOnly" value="1" />
            <input type="hidden" name="news" value={news ? "0" : "1"} />
            {news ? n.newsOn : n.newsLabel} ·{" "}
            <button className="rounded font-bold underline hover:text-white" disabled={pending}>
              {news ? n.newsTurnOff : n.newsTurnOn}
            </button>
          </form>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-[#ff8a8a]">{error}</p>}
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-lg bg-black/25 p-4">
      <h3 className="font-bold">{title ?? n.boxTitle}</h3>
      <p className="mt-1 text-sm text-muted">
        {once && current ? fmt(n.boxOnce, { email: current }) : policy === 2 ? n.boxBodyV2 : n.boxBody}
      </p>
      <form action={action} className="mt-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="notify-email">
            {n.email}
          </label>
          <input
            id="notify-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            defaultValue={current ?? ""}
            placeholder={n.emailPlaceholder}
            className="field min-w-0 flex-1"
          />
          <button className="btn-primary whitespace-nowrap" disabled={pending}>
            {pending ? n.saving : once ? n.turnOn : n.save}
          </button>
        </div>
        {/* Under the email row, not inside it: in the row it squeezed the email field to nothing. */}
        {policy === 2 && (
          <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm text-muted">
            <input type="checkbox" name="news" value="1" defaultChecked={news} className="mt-1 h-4 w-4 shrink-0 accent-[#1ed760]" />
            <span>
              {n.newsLabel}
              <span className="block text-xs">{n.newsHint}</span>
            </span>
          </label>
        )}
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-[#ff8a8a]">{error}</p>}
    </div>
  );
}
