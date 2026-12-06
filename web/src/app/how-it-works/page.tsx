import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { t } from "@/lib/copy";
import { publicPage } from "@/lib/seo";

export const metadata: Metadata = {
  title: t.how.metaTitle,
  ...publicPage("/how-it-works", t.how.metaTitle, t.how.description, "article"),
};

export default function HowItWorks() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-16 pt-4 sm:px-5 sm:pt-6">
      <h1 className="text-4xl font-black leading-tight tracking-tight sm:text-5xl">{t.how.title}</h1>
      <p className="mt-4 text-lg text-white/90">{t.how.lede}</p>

      <ol className="mt-10 space-y-4">
        {t.how.sections.map((s, i) => (
          <li key={i} className="rounded-xl bg-elevated p-5 sm:p-6">
            <h2 className="text-lg font-bold">{s.t}</h2>
            <p className="mt-2 text-muted">{s.d}</p>
          </li>
        ))}
      </ol>

      <section id="why" className="mt-14 scroll-mt-20">
        <h2 className="text-2xl font-black tracking-tight">{t.how.evidence.title}</h2>
        <p className="mt-2 text-white/90">{t.how.evidence.lede}</p>

        <div className="mt-6 rounded-xl bg-elevated p-5 sm:p-6">
          <h3 className="text-lg font-bold">{t.how.evidence.spotifyTitle}</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-muted">
            {t.how.evidence.spotify.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
          <ul className="mt-4 space-y-1 text-sm">
            {t.how.evidence.sources.map((src) => (
              <li key={src.url}>
                <a href={src.url} target="_blank" rel="noopener noreferrer" className="rounded underline hover:text-white">
                  {src.label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-4 rounded-xl bg-elevated p-5 sm:p-6">
          <h3 className="text-lg font-bold">{t.how.evidence.dataTitle}</h3>
          <p className="mt-1 text-sm text-muted">{t.how.evidence.dataNote}</p>
          <dl className="mt-4 space-y-3">
            {t.how.evidence.data.map((x, i) => (
              <div key={i} className="flex flex-col gap-1 sm:flex-row sm:gap-4">
                <dt className="shrink-0 font-black text-accent sm:w-28">{x.stat}</dt>
                <dd className="text-muted">{x.d}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-white/90">{t.how.evidence.dataFoot}</p>
        </div>
      </section>

      <section id="counting" className="mt-14 scroll-mt-20">
        <h2 className="text-2xl font-black tracking-tight">{t.how.counting.title}</h2>
        <p className="mt-2 text-white/90">{t.how.counting.lede}</p>
        <ol className="mt-6 space-y-3">
          {t.how.counting.changes.map((c, i) => (
            <li key={i} className="rounded-xl bg-elevated p-5">
              <p className="text-sm font-bold text-accent">{c.date}</p>
              <p className="mt-1 text-muted">{c.d}</p>
            </li>
          ))}
        </ol>
      </section>

      <h2 id="faq" className="mt-14 text-2xl font-black tracking-tight">
        {t.how.faqTitle}
      </h2>
      <div className="mt-4 space-y-3">
        {t.how.faq.map((f, i) => (
          <details key={i} className="group rounded-xl bg-elevated p-5">
            <summary className="cursor-pointer list-none font-bold marker:hidden">
              <span className="mr-2 inline-block text-muted transition-transform group-open:rotate-90">›</span>
              {f.q}
            </summary>
            <p className="mt-3 text-muted">{f.a}</p>
          </details>
        ))}
      </div>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: t.how.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />

      <Link href="/find" className="btn-primary mt-10 inline-block text-lg">
        {t.how.cta}
      </Link>
    </div>
  );
}
