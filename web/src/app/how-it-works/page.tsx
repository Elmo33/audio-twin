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
