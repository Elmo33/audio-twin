import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PartnerEquals } from "@/components/PartnerEquals";

export const metadata: Metadata = { title: "Partner box preview", robots: { index: false } };

/** Both versions of the Equals box side by side. Only exists under `next dev`. */
export default function PartnerPreview() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="mx-auto w-full max-w-5xl space-y-10 px-4 py-10 sm:px-10">
      <p className="text-sm text-muted">
        Dev preview. Pick the live version with NEXT_PUBLIC_EQUALS_PARTNER = big | minimal | off.
      </p>
      <div className="grid gap-10 lg:grid-cols-2">
        <div className="space-y-3">
          <h1 className="text-lg font-bold">minimal</h1>
          <PartnerEquals variant="minimal" />
        </div>
        <div className="space-y-3">
          <h2 className="text-lg font-bold">big</h2>
          <PartnerEquals variant="big" />
        </div>
      </div>
      <div className="max-w-xl space-y-3">
        <h2 className="text-lg font-bold">big, at matches-page width</h2>
        <PartnerEquals variant="big" />
      </div>
    </div>
  );
}
