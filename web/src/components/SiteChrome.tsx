import Link from "next/link";
import { t } from "@/lib/copy";

export function Header() {
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 bg-base/80 px-4 py-3 backdrop-blur sm:px-5 sm:py-4">
      <Link href="/" className="flex items-center gap-2 rounded text-lg font-black tracking-tight">
        <Logo />
        audio twin
      </Link>
      <Link href="/matches" className="rounded text-sm font-bold text-muted hover:text-white">
        {t.common.myMatches}
      </Link>
    </header>
  );
}

export function Footer() {
  return <footer className="px-5 py-8 text-center text-xs text-muted">{t.common.footer}</footer>;
}

function Logo() {
  return (
    <span className="relative inline-flex h-7 w-7 items-center justify-center">
      <span className="absolute left-0 h-5 w-5 rounded-full bg-accent mix-blend-screen" />
      <span className="absolute right-0 h-5 w-5 rounded-full bg-[#ff6ad5] mix-blend-screen" />
    </span>
  );
}
