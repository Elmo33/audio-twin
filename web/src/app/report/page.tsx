import type { Metadata } from "next";
import { Suspense } from "react";
import { t } from "@/lib/copy";
import { NOINDEX } from "@/lib/seo";
import { ReportForm } from "./ReportForm";

export const metadata: Metadata = { title: t.report.metaTitle, robots: NOINDEX };

export default function ReportPage() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-16 pt-4 sm:px-5 sm:pt-6">
      <h1 className="text-4xl font-black leading-tight tracking-tight">{t.report.title}</h1>
      <p className="mt-4 text-lg text-white/90">{t.report.lede}</p>
      {/* Reads ?from= and ?ref= on the client, so the page itself stays static. */}
      <Suspense>
        <ReportForm />
      </Suspense>
    </div>
  );
}
