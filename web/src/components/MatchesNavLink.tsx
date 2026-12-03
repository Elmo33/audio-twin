"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { fmt, t } from "@/lib/copy";
import { SESSION_FLAG } from "@/lib/session-flag";

// The count is kept per tab for a few minutes, so browsing the site costs one function call per
// visit, not one per page.
const CACHE_KEY = "twin_waiting";
const CACHE_MS = 5 * 60 * 1000;

function readCache(): number | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { n, at } = JSON.parse(raw) as { n: number; at: number };
    return Date.now() - at < CACHE_MS ? n : null;
  } catch {
    return null;
  }
}

function writeCache(n: number | null) {
  try {
    if (n === null) sessionStorage.removeItem(CACHE_KEY);
    else sessionStorage.setItem(CACHE_KEY, JSON.stringify({ n, at: Date.now() }));
  } catch {
    // Storage can be unavailable (private mode, blocked): the badge just refetches next time.
  }
}

/**
 * "My matches" in the header, with a badge when matches are waiting on this person's "yes". Most
 * people submit once and never come back, so a returning visitor on any page should see that their
 * twin may be waiting. Only people with a card (SESSION_FLAG) ask the server.
 */
export function MatchesNavLink() {
  // usePathname is only known at request time, so the badge streams in after the prerendered page;
  // until then the plain link shows, in the same spot.
  return (
    <Suspense fallback={<NavLink waiting={0} />}>
      <WithBadge />
    </Suspense>
  );
}

function WithBadge() {
  const pathname = usePathname();
  const [waiting, setWaiting] = useState(0);
  // On the match pages the person is already looking, and confirming there changes the count.
  const onMatches = pathname.startsWith("/matches");

  useEffect(() => {
    if (onMatches) {
      writeCache(null);
      return;
    }
    if (!document.cookie.split("; ").includes(`${SESSION_FLAG}=1`)) return;
    const cached = readCache();
    const load: Promise<number | null> =
      cached !== null
        ? Promise.resolve(cached)
        : fetch("/api/waiting", { cache: "no-store" })
            .then((res) => (res.ok ? (res.json() as Promise<{ waiting: number }>) : null))
            .then((data) => {
              if (!data) return null;
              writeCache(data.waiting);
              return data.waiting;
            });
    let cancelled = false;
    load
      .then((n) => {
        if (!cancelled && n !== null) setWaiting(n);
      })
      .catch(() => {
        // Optional extra: no badge if it fails.
      });
    return () => {
      cancelled = true;
    };
  }, [onMatches]);

  return <NavLink waiting={onMatches ? 0 : waiting} />;
}

function NavLink({ waiting: shown }: { waiting: number }) {
  return (
    <Link
      href="/matches"
      className="relative inline-flex items-center gap-1.5 whitespace-nowrap rounded text-xs font-bold text-muted hover:text-white sm:text-sm"
      aria-label={shown > 0 ? fmt(t.common.myMatchesWaiting, { n: shown }) : undefined}
    >
      {t.common.myMatches}
      {shown > 0 && (
        <span
          aria-hidden="true"
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ff6ad5] px-1.5 text-[11px] font-black text-black"
        >
          {shown > 9 ? "9+" : shown}
        </span>
      )}
    </Link>
  );
}
