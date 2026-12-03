import type { Metadata } from "next";
import Link from "next/link";
import { HOME_DESCRIPTION, HOME_TITLE, SITE_NAME, publicPage } from "@/lib/seo";
import { Suspense, type ReactNode } from "react";
import { cacheLife } from "next/cache";
import { CampaignRef } from "@/components/CampaignRef";
import { JsonLd } from "@/components/JsonLd";
import { ShareSearch } from "@/components/ShareSearch";
import { countSearchers } from "@/lib/data";
import { getMatchStats, perfectFound } from "@/lib/stats";
import { fmt, t, type Dict } from "@/lib/copy";
import { FEATURED_POST_URL, PUBLIC_ORIGIN, REPO_URL, X_HANDLE, X_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  // Campaign visits (/?ref=…) keep attribution client-side but declare the clean URL.
  ...publicPage("/", HOME_TITLE, HOME_DESCRIPTION),
};

// Tells search engines the site's name (otherwise they may show the host) and which profiles are ours.
const SITE_LD = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${PUBLIC_ORIGIN}/#org`, url: `${PUBLIC_ORIGIN}/`, name: SITE_NAME, sameAs: [X_URL, REPO_URL].filter(Boolean) },
    {
      "@type": "WebSite",
      "@id": `${PUBLIC_ORIGIN}/#site`,
      url: `${PUBLIC_ORIGIN}/`,
      name: SITE_NAME,
      description: HOME_DESCRIPTION,
      inLanguage: "en",
      publisher: { "@id": `${PUBLIC_ORIGIN}/#org` },
    },
    {
      "@type": "WebApplication",
      "@id": `${PUBLIC_ORIGIN}/#app`,
      url: `${PUBLIC_ORIGIN}/`,
      name: SITE_NAME,
      description: HOME_DESCRIPTION,
      applicationCategory: "SocialNetworkingApplication",
      operatingSystem: "Any",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      publisher: { "@id": `${PUBLIC_ORIGIN}/#org` },
    },
  ],
};

const STEP_COLORS = ["from-[#1e3264] to-[#2d46b9]", "from-[#0d73ec] to-[#1ed760]", "from-[#e13300] to-[#f59b23]"];

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-16 px-4 pb-16 pt-4 sm:px-5 sm:pt-6">
      <JsonLd data={SITE_LD} />
      <Suspense>
        <CampaignRef />
      </Suspense>
      <section className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#7b2ff7] via-[#c23cc9] to-[#ff6a3d] px-5 py-14 sm:px-12 sm:py-24">
        <div className="pointer-events-none absolute -right-20 -top-20 -z-10 h-80 w-80 rounded-full bg-accent/40 blur-3xl" />
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-white/85">{t.landing.eyebrow}</p>
        <h1 className="mt-3 max-w-2xl text-5xl font-black leading-[0.95] tracking-tight sm:text-7xl">{t.landing.title}</h1>
        <p className="mt-6 max-w-lg text-lg text-white/95">{t.landing.subtitle}</p>
        <div className="mt-10 flex flex-wrap items-center gap-x-4 gap-y-3">
          <Link href="/find" className="btn-primary text-lg">
            {t.landing.cta}
          </Link>
          <span className="flex items-center gap-2 text-sm font-semibold text-white">
            <span aria-hidden>✓</span>
            {t.landing.noLogin}
          </span>
        </div>
        <Suspense fallback={<p className="mt-4 h-5" />}>
          <Counter t={t} />
        </Suspense>
        <Suspense>
          <MatchStatsLines t={t} />
        </Suspense>
      </section>

      <section>
        <h2 className="mb-6 text-2xl font-bold">{t.landing.howTitle}</h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {t.landing.steps.map((s, i) => (
            <li key={i} className={`rounded-xl bg-gradient-to-br ${STEP_COLORS[i]} p-6`}>
              <p className="text-4xl font-black text-white/50">{String(i + 1).padStart(2, "0")}</p>
              <p className="mt-6 text-xl font-bold">{s.t}</p>
              <p className="mt-2 text-sm text-white/90">{s.d}</p>
            </li>
          ))}
        </ol>
        <Link href="/how-it-works" prefetch={false} className="mt-4 inline-block rounded text-sm font-bold text-muted hover:text-white">
          {t.landing.howMore}
        </Link>
      </section>

      <section className="rounded-xl bg-elevated p-6 sm:p-8">
        <h2 className="text-xl font-bold">{t.landing.realTitle}</h2>
        <figure className="mt-3 max-w-2xl space-y-2 border-l-4 border-accent pl-4">
          {t.landing.realLines.map((l) => (
            <p key={l}>{l}</p>
          ))}
          <p className="font-semibold text-white">🎧 {t.landing.realSong}</p>
          <p className="text-muted">{t.landing.realBody}</p>
        </figure>
        {FEATURED_POST_URL && (
          <a
            href={FEATURED_POST_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-block rounded text-sm font-bold text-muted hover:text-white"
          >
            {t.landing.realLink}
          </a>
        )}
      </section>

      <section className="rounded-xl bg-gradient-to-br from-[#2a2140] to-[#3b1d6e] p-6 sm:p-8">
        <h2 className="text-xl font-bold">{t.landing.cousinTitle}</h2>
        <p className="mt-2 max-w-2xl text-white/90">{t.landing.cousinBody}</p>
        <Link href="/find" className="btn-ghost mt-5">
          {t.landing.cousinCta}
        </Link>
      </section>

      <section className="rounded-xl bg-elevated p-6 sm:p-8">
        <h2 className="text-xl font-bold">{t.landing.trollTitle}</h2>
        <p className="mt-2 max-w-2xl text-muted">{t.landing.trollBody}</p>
      </section>

      {/* Right above the footer's donation card. Leads with the visitor's own reason to share; the volunteer ask is one line. */}
      <section className="rounded-xl bg-gradient-to-br from-[#3b1d6e] via-[#7b2ff7] to-[#c23cc9] p-6 sm:p-8">
        <h2 className="text-xl font-bold">{t.landing.helpTitle}</h2>
        <p className="mt-2 max-w-2xl text-white/90">{t.landing.helpBody}</p>
        <div className="mt-5">
          <ShareSearch twinCard={null} label={t.landing.helpShare} />
        </div>
        {X_URL && X_HANDLE && (
          <p className="mt-5 max-w-2xl text-sm text-white/85">
            {t.landing.helpVolunteer}{" "}
            <a
              href={X_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded font-bold text-white underline decoration-white/50 underline-offset-2 hover:decoration-white"
            >
              {fmt(t.landing.helpVolunteerCta, { handle: X_HANDLE })}
            </a>
          </p>
        )}
      </section>
    </div>
  );
}

// Cached so the most-visited page never waits on the database.
async function cachedCount() {
  "use cache";
  cacheLife("minutes");
  return countSearchers();
}

// Hidden until there are enough to be worth showing: a count of two or three looks like an empty site.
const STATS_MIN_SHOWN = 10;
// The "new cards" line shows momentum; a handful an hour would say the opposite.
const NEW_CARDS_MIN_SHOWN = 50;

/**
 * Perfect pairs found so far and how many haven't met (that line sends people to their matches),
 * audio cousins, and new cards in the last hour. Every line is meant to make trying feel worth it:
 * no odds, since with hundreds of thousands searching any "1 in N" looks hopeless even when the
 * site is working.
 */
async function MatchStatsLines({ t }: { t: Dict }) {
  const stats = await getMatchStats();
  if (!stats) return null;
  const found = perfectFound(stats);
  return (
    <div className="mt-2 space-y-1.5 text-sm font-semibold text-white/90">
      {found >= STATS_MIN_SHOWN && (
        <StatLine icon="✨">
          {fmt(t.landing.statsFound, { n: found.toLocaleString() })}
          {stats.waiting > 0 && (
            <>
              {" "}
              {fmt(t.landing.statsWaiting, { n: stats.waiting.toLocaleString() })}{" "}
              <Link href="/matches" className="rounded underline decoration-white/50 underline-offset-2 hover:decoration-white">
                {t.landing.statsCheck}
              </Link>
            </>
          )}
        </StatLine>
      )}
      {stats.cousins > 0 && (
        <StatLine icon="🎧">
          {fmt(stats.cousins === 1 ? t.landing.statsCousinsOne : t.landing.statsCousins, { n: stats.cousins.toLocaleString() })}
        </StatLine>
      )}
      {stats.newLastHour >= NEW_CARDS_MIN_SHOWN && (
        <StatLine icon="🔥">
          {fmt(t.landing.statsNew, { n: stats.newLastHour.toLocaleString() })}
        </StatLine>
      )}
    </div>
  );
}

async function Counter({ t }: { t: Dict }) {
  const n = await cachedCount();
  if (n < 5) return <p className="mt-4 h-5" />;
  return (
    <div className="mt-4 text-sm font-semibold text-white/90">
      <StatLine icon={<span className="h-2 w-2 animate-pulse rounded-full bg-accent" />}>
        {fmt(t.landing.searching, { n: n.toLocaleString() })}
      </StatLine>
    </div>
  );
}

/**
 * One line of the hero's counters. Emoji are drawn from a different font than the text, so inline
 * they sit a little high or low, and a dot is narrower than an emoji. A fixed slot, as tall as the
 * first line of text, centres every icon on that line and starts every line's text at the same x.
 */
function StatLine({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2">
      <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center text-[13px] leading-none">
        {icon}
      </span>
      <span className="leading-5">{children}</span>
    </p>
  );
}
