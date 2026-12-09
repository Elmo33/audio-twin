"use client";

import { useActionState } from "react";
import { saveContact, type ContactState } from "@/app/actions";
import { t } from "@/lib/copy";

/**
 * "You haven't left a contact": shown on the match pages to people who skipped it on the form, at the
 * point it starts to matter (they said yes, or someone is waiting on them). Saves the same contact
 * field as the form. `adult` is whether the card already has the 18+ tick; without it the box asks.
 */
export function ContactBox({ title, body, adult }: { title: string; body: string; adult: boolean }) {
  const [state, run, pending] = useActionState<ContactState, FormData>(saveContact, null);
  const c = t.contactBox;
  if (state?.saved) {
    return (
      <section className="rounded-xl border border-accent/40 bg-elevated p-5 sm:p-6">
        <p role="status" className="font-bold text-accent">
          ✓ {c.saved}
        </p>
      </section>
    );
  }
  const error = state?.error === "invalid" ? c.invalid : state?.error === "adult" ? c.adultNeeded : state?.error ? c.failed : null;
  return (
    <section className="rounded-xl border border-[#facc15]/50 bg-[#facc15]/10 p-5 sm:p-6">
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="mt-1 max-w-2xl text-sm text-white/90">{body}</p>
      <form action={run} className="mt-3">
        {!adult && (
          <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" name="adult" value="1" required className="h-4 w-4 shrink-0 accent-[#1ed760]" />
            {c.adult}
          </label>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="contact-box">
            {c.label}
          </label>
          <input
            id="contact-box"
            name="contact"
            required
            maxLength={120}
            autoComplete="off"
            autoCapitalize="none"
            placeholder={c.placeholder}
            className="field min-w-0 flex-1"
          />
          <button className="btn-primary whitespace-nowrap" disabled={pending}>
            {pending ? c.saving : c.save}
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-[#ff8a8a]">
          {error}
        </p>
      )}
    </section>
  );
}
