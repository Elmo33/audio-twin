import type { Metadata } from "next";
import Link from "next/link";
import { t } from "@/lib/copy";

export const metadata: Metadata = {
  title: t.how.title,
  description: t.how.description,
  alternates: { canonical: "/how-it-works" },
  openGraph: { url: "/how-it-works", title: t.how.title, description: t.how.description, siteName: "Audio Twin", type: "article" },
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

      <Link href="/find" className="btn-primary mt-10 inline-block text-lg">
        {t.how.cta}
      </Link>
    </div>
  );
}
