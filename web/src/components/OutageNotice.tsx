"use client";

import { fmt, t } from "@/lib/copy";

/** Shared body of error.tsx and global-error.tsx. */
export function OutageNotice({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-10 pt-8 sm:px-5 sm:pt-12">
      <section role="alert" className="rounded-2xl bg-gradient-to-br from-[#3b1d6e] via-[#7b2ff7] to-[#c23cc9] p-6 sm:p-8">
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{t.outage.title}</h1>
        <p className="mt-3 text-lg">{t.outage.body}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={() => retry()} className="btn-primary">
            {t.outage.retry}
          </button>
          {/* A full page load, not next/link: it must work even if client navigation is what broke. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className="btn-ghost">
            {t.outage.home}
          </a>
        </div>
        {digest && <p className="mt-6 text-xs text-white/70">{fmt(t.outage.reference, { id: digest })}</p>}
      </section>
    </div>
  );
}
