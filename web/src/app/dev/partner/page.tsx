import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PartnerEquals } from "@/components/PartnerEquals";
import { Partner1soul } from "@/components/Partner1soul";

export const metadata: Metadata = { title: "Partner box preview", robots: { index: false } };

/** The Equals box at landing-page and matches-page widths. Only exists under `next dev`. */
export default function PartnerPreview() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="mx-auto w-full max-w-5xl space-y-10 px-4 py-10 sm:px-10">
      <p className="text-sm text-muted">
        Dev preview. On the live site it shows unless NEXT_PUBLIC_EQUALS_PARTNER=off, and only to cards that ticked 18+ or gave an age of 18+.
      </p>
      <div className="space-y-3">
        <h1 className="text-lg font-bold">Landing page width</h1>
        <PartnerEquals />
      </div>
      <div className="max-w-xl space-y-3">
        <h2 className="text-lg font-bold">Matches page width (no matches yet)</h2>
        <PartnerEquals />
      </div>
      <div className="max-w-xl space-y-3">
        <h2 className="text-lg font-bold">1soul line (bottom of the matches page)</h2>
        <Partner1soul />
      </div>
    </div>
  );
}
