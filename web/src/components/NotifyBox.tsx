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
export function NotifyBox({ current, once }: { current: string | null; once: boolean }) {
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
        {error && <p role="alert" className="mt-2 text-sm text-[#ff8a8a]">{error}</p>}
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-lg bg-black/25 p-4">
      <h3 className="font-bold">{n.boxTitle}</h3>
      <p className="mt-1 text-sm text-muted">{once && current ? fmt(n.boxOnce, { email: current }) : n.boxBody}</p>
      <form action={action} className="mt-3 flex flex-col gap-2 sm:flex-row">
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
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-[#ff8a8a]">{error}</p>}
    </div>
  );
}
