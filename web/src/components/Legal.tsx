import type { ReactNode } from "react";

export const LEGAL_UPDATED = "2 December 2026";
export const CONTACT = "GitHub (Elmo33/audio-twin)";
export const CONTACT_URL = "https://github.com/Elmo33/audio-twin/issues";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto w-full max-w-2xl px-4 pb-16 pt-4 sm:px-5 sm:pt-6">
      <h1 className="text-4xl font-black leading-tight tracking-tight">{title}</h1>
      <p className="mt-2 text-sm text-muted">Last updated: {LEGAL_UPDATED}</p>
      <div className="mt-8 space-y-8 text-white/90 [&_a]:underline [&_li]:mt-1 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
    </article>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-xl font-bold text-white">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
