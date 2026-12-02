import Link from "next/link";
import { t } from "@/lib/copy";

export function BetaBanner() {
  return (
    <div role="note" className="bg-[#2a2140] px-4 py-2 text-center text-xs leading-relaxed text-white/90 sm:text-sm">
      <span className="mr-2 rounded-full bg-[#ff6ad5] px-2 py-0.5 text-[11px] font-black uppercase tracking-wide text-black">
        {t.common.betaTag}
      </span>
      {t.common.beta}
    </div>
  );
}

export function Header() {
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 bg-base/80 px-4 py-3 backdrop-blur sm:px-5 sm:py-4">
      <Link href="/" className="flex items-center gap-2 rounded text-lg font-black tracking-tight">
        <Logo />
        audio twin
      </Link>
      <nav className="flex items-center gap-3 sm:gap-5">
        <Link href="/how-it-works" className="whitespace-nowrap rounded text-xs font-bold text-muted hover:text-white sm:text-sm">
          {t.common.howItWorks}
        </Link>
        <Link href="/matches" className="whitespace-nowrap rounded text-xs font-bold text-muted hover:text-white sm:text-sm">
          {t.common.myMatches}
        </Link>
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="px-5 py-8 text-center text-xs text-muted">
      <div className="mx-auto mb-8 max-w-xl rounded-xl bg-elevated p-5 text-left sm:p-6">
        <p className="text-lg font-bold text-white">{t.common.supportTitle}</p>
        <p className="mt-2 text-sm">{t.common.supportBody}</p>
        <a href={t.common.sponsorUrl} className="btn-ghost mt-4 inline-block text-sm">
          {t.common.supportCta}
        </a>
      </div>
      <p>{t.common.footer}</p>
      <nav className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-2">
        <Link href="/privacy" className="rounded underline hover:text-white">
          {t.common.privacy}
        </Link>
        <Link href="/terms" className="rounded underline hover:text-white">
          {t.common.terms}
        </Link>
        <a href="https://github.com/Elmo33/audio-twin" className="rounded underline hover:text-white">
          {t.common.openSource}
        </a>
      </nav>
      <p className="mt-3">
        {t.common.cityData}{" "}
        <a href="https://www.geonames.org/" className="underline hover:text-white">
          GeoNames
        </a>{" "}
        (
        <a href="https://creativecommons.org/licenses/by/4.0/" className="underline hover:text-white">
          CC BY 4.0
        </a>
        )
      </p>
    </footer>
  );
}

function Logo() {
  return (
    <span className="relative inline-flex h-7 w-7 items-center justify-center">
      <span className="absolute left-0 h-5 w-5 rounded-full bg-accent mix-blend-screen" />
      <span className="absolute right-0 h-5 w-5 rounded-full bg-[#ff6ad5] mix-blend-screen" />
    </span>
  );
}
