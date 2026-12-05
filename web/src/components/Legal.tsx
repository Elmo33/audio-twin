import type { ReactNode } from "react";

export const LEGAL_UPDATED = "5 December 2026";
/** The date the original privacy policy (/privacy/v1) was last updated. */
export const PRIVACY_V1_UPDATED = "4 December 2026";
/** Private contact: the Report a problem form, which only the maintainer reads. */
export const CONTACT = "the Report a problem form";
export const CONTACT_URL = "/report";
export const PRIVACY_CONTACT_URL = "/report?kind=privacy";
/** Who is responsible for the data (GDPR Art. 13(1)(a)). Mail to this address arrives in Resend (MX record). */
export const CONTROLLER = "Saba Momtselidze";
export const PRIVACY_EMAIL = "privacy@audiotwinapp.com";

export function LegalPage({ title, updated = LEGAL_UPDATED, children }: { title: string; updated?: string; children: ReactNode }) {
  return (
    <article className="mx-auto w-full max-w-2xl px-4 pb-16 pt-4 sm:px-5 sm:pt-6">
      <h1 className="text-4xl font-black leading-tight tracking-tight">{title}</h1>
      <p className="mt-2 text-sm text-muted">Last updated: {updated}</p>
      <div className="mt-8 space-y-8 text-white/90 [&_a]:underline [&_li]:mt-1 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
    </article>
  );
}

export function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="mb-2 text-xl font-bold text-white">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
