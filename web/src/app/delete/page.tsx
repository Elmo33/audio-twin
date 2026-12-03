import Link from "next/link";
import { Suspense } from "react";
import { navigation } from "next/cache";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { deleteMe } from "../actions";
import { DeleteButton } from "./DeleteButton";
import { currentUser } from "@/lib/data";
import { NOINDEX } from "@/lib/seo";
import { t } from "@/lib/copy";

export const metadata: Metadata = { title: t.matches.delete, robots: NOINDEX };
export const ensureStatic = "prefetch";

export default function DeletePage() {
  return (
    <Suspense fallback={<DeleteSkeleton />}>
      <ConfirmDelete />
    </Suspense>
  );
}

async function ConfirmDelete() {
  await navigation();
  const user = await currentUser();
  if (!user) redirect("/matches");

  return (
    <div className="mx-auto w-full max-w-xl px-5 py-12 sm:py-20">
      <section className="rounded-2xl border border-danger/30 bg-elevated p-6 sm:p-8">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-danger/15 text-danger">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-7 w-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18" />
            <path d="M8 6V4h8v2" />
            <path d="m19 6-1 14H6L5 6" />
            <path d="M10 11v5M14 11v5" />
          </svg>
        </div>
        <p className="mt-6 text-xs font-bold uppercase tracking-[0.18em] text-danger">{t.matches.deleteEyebrow}</p>
        <h1 className="mt-2 text-3xl font-black sm:text-4xl">{t.matches.deleteTitle}</h1>
        <p className="mt-4 leading-relaxed text-muted">{t.matches.deleteBody}</p>
        <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row">
          <Link href="/matches" className="btn-ghost">{t.matches.deleteKeep}</Link>
          <form action={deleteMe}>
            <DeleteButton />
          </form>
        </div>
      </section>
    </div>
  );
}

function DeleteSkeleton() {
  return (
    <div className="mx-auto w-full max-w-xl px-5 py-12 sm:py-20">
      <section aria-hidden="true" className="animate-pulse rounded-2xl border border-white/10 bg-elevated p-6 sm:p-8">
        <div className="h-14 w-14 rounded-full bg-white/10" />
        <div className="mt-6 h-3 w-32 rounded bg-white/10" />
        <div className="mt-3 h-9 w-3/4 rounded bg-white/10" />
        <div className="mt-5 h-12 rounded bg-white/10" />
        <div className="mt-8 flex gap-3">
          <div className="h-12 w-36 rounded-full bg-white/10" />
          <div className="h-12 w-48 rounded-full bg-white/10" />
        </div>
      </section>
    </div>
  );
}
