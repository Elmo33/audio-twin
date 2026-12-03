import Link from "next/link";
import { t } from "@/lib/copy";

/**
 * The "Before you start" card. /find renders it on the server as the loading state (no `onStart`, so
 * Start is disabled), which gives the static page real text; the form then shows the same card.
 */
export function FindIntro({ onStart }: { onStart?: () => void }) {
  return (
    <div className="mx-auto w-full max-w-md px-4 pb-10" aria-busy={onStart ? undefined : true}>
      <section className={`${onStart ? "animate-[fadeIn_.35s_ease-out] " : ""}rounded-2xl bg-gradient-to-br from-[#7b2ff7] via-[#c23cc9] to-[#ff6a3d] p-6 shadow-2xl`}>
        <h1 className="text-3xl font-black leading-tight tracking-tight">{t.find.intro.title}</h1>
        <p className="mt-4 text-white/95">{t.find.intro.body}</p>
        <p className="mt-4 rounded-md bg-black/25 p-3 font-semibold">{t.find.intro.both}</p>
        <p className="mt-4 text-white/95">
          {t.find.intro.close}{" "}
          <Link href="/how-it-works" target="_blank" prefetch={false} className="font-bold underline">
            {t.common.howItWorks}
          </Link>
        </p>
        <p className="mt-4 text-sm text-white/85">{t.find.intro.quick}</p>
      </section>
      <div className="mt-6 flex items-center justify-end gap-3">
        {!onStart && <span className="text-sm text-muted">{t.find.intro.loading}</span>}
        <button type="button" className="btn-primary" disabled={!onStart} onClick={onStart}>
          {t.find.intro.start}
        </button>
      </div>
    </div>
  );
}
