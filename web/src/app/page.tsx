import type { Metadata } from "next";
import Link from "next/link";
import { HOME_DESCRIPTION, HOME_TITLE, SITE_NAME, publicPage } from "@/lib/seo";
import { Suspense, type ReactNode } from "react";
import { cacheLife } from "next/cache";
import { CampaignLink } from "@/components/CampaignLink";
import { PartnerLanding } from "@/components/PartnerEquals";
import { JsonLd } from "@/components/JsonLd";
import { countSearchers } from "@/lib/data";
import { getMatchStats, perfectFound } from "@/lib/stats";
import { PROOF_TOP, getProof } from "@/lib/proof";
import { fmt, t, type Dict } from "@/lib/copy";
import { INSTAGRAM_URL, PUBLIC_ORIGIN, REPO_URL, X_URL } from "@/lib/site";
import { StickyMobileCta } from "@/components/StickyMobileCta";

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  // Campaign visits (/?ref=…) keep attribution client-side but declare the clean URL.
  ...publicPage("/", HOME_TITLE, HOME_DESCRIPTION),
};

// Tells search engines the site's name (otherwise they may show the host) and which profiles are ours.
const SITE_LD = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${PUBLIC_ORIGIN}/#org`, url: `${PUBLIC_ORIGIN}/`, name: SITE_NAME, sameAs: [X_URL, INSTAGRAM_URL, REPO_URL].filter(Boolean) },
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
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-16 px-4 pb-8 pt-4 sm:px-5 sm:pt-6">
      <JsonLd data={SITE_LD} />
      <section className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#7b2ff7] via-[#c23cc9] to-[#ff6a3d] px-5 py-14 sm:px-12 sm:py-24">
        <div className="pointer-events-none absolute -right-20 -top-20 -z-10 h-80 w-80 rounded-full bg-accent/40 blur-3xl" />
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-white/85">{t.landing.eyebrow}</p>
        <h1 className="mt-3 max-w-2xl text-5xl font-black leading-[0.95] tracking-tight sm:text-7xl">{t.landing.title}</h1>
        <p className="mt-6 max-w-lg text-lg text-white/95">{t.landing.subtitle}</p>
        <div className="mt-10 flex flex-wrap items-center gap-x-4 gap-y-3">
          <CampaignLink href="/find" data-sticky-mobile-cta-hero className="btn-primary text-lg">
            {t.landing.cta}
          </CampaignLink>
          {/* For people coming back: most made a card once and never checked it again. */}
          <Link href="/matches" prefetch={false} className="btn-ghost text-lg">
            {t.landing.checkCta}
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

      <TwinStory t={t} />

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

      {/* The numbers behind the story above: real cards against fake ones. Below the fold now that
          there's a real pair to show first. */}
      <Suspense>
        <Proof t={t} />
      </Suspense>

      <PartnerLanding />

      <section className="rounded-xl bg-elevated p-6 sm:p-8">
        <h2 className="text-xl font-bold">{t.landing.trollTitle}</h2>
        <p className="mt-2 max-w-2xl text-muted">{t.landing.trollBody}</p>
      </section>

      <section className="rounded-xl bg-gradient-to-br from-[#2a2140] to-[#3b1d6e] p-6 sm:p-8">
        <h2 className="text-xl font-bold">{t.landing.cousinTitle}</h2>
        <p className="mt-2 max-w-2xl text-white/90">{t.landing.cousinBody}</p>
        <CampaignLink href="/find" data-sticky-mobile-cta-stop className="btn-ghost mt-5">
          {t.landing.cousinCta}
        </CampaignLink>
      </section>
      <StickyMobileCta />
    </div>
  );
}

// Two twins who found each other here, shown with their OK: each one's own Wrapped screens (the
// profile card and "How you're connected"), cropped to the same shape. Nothing else about them is
// shown or stored: these are static files, not rows.
const STORY_SCREENS = [
  [
    { src: "/twins/a-card.jpg", alt: t.landing.storyAltCard1 },
    { src: "/twins/a-connected.jpg", alt: t.landing.storyAltConnected },
  ],
  [
    { src: "/twins/b-card.jpg", alt: t.landing.storyAltCard2 },
    { src: "/twins/b-connected.jpg", alt: t.landing.storyAltConnected },
  ],
];

/**
 * The proof people ask for: a real pair, side by side. Then the ask. Most twins on the site are one
 * yes short, so the box under the screens sends people back to their matches before anything else.
 */
function TwinStory({ t }: { t: Dict }) {
  const L = t.landing;
  const check = (
    <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-accent">
      <path d="M5 12l5 5L19 7" />
    </svg>
  );
  return (
    <section className="flex flex-col gap-7">
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="inline-flex items-center gap-2 rounded-full bg-accent/10 px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-[0.12em] text-accent">
          <span aria-hidden className="h-2 w-2 rounded-full bg-accent" />
          {L.storyEyebrow}
        </p>
        <h2 className="text-4xl font-black leading-none tracking-tight sm:text-6xl">{L.storyTitle}</h2>
        <p className="max-w-xl text-lg text-muted">{L.storyBody}</p>
      </div>

      <div className="flex flex-col items-center justify-center gap-4 lg:flex-row">
        {STORY_SCREENS.map((screens, i) => (
          <div key={i} className="contents">
            {i === 1 && (
              <div className="flex shrink-0 flex-col items-center gap-2">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-accent text-black">
                  <svg aria-hidden width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 7h11l-3-3" />
                    <path d="M17 17H6l3 3" />
                  </svg>
                </span>
                <span className="text-xs font-extrabold uppercase tracking-widest text-accent">{L.storyLink}</span>
              </div>
            )}
            <figure className="w-full max-w-md rounded-2xl bg-elevated p-3.5">
              <div className="flex gap-2.5">
                {screens.map((img) => (
                  // Plain <img>: static files the size they're shown at, so the image optimizer adds nothing.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={img.src}
                    src={img.src}
                    alt={img.alt}
                    width={640}
                    height={896}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[5/7] min-w-0 flex-1 rounded-xl object-cover"
                  />
                ))}
              </div>
              <figcaption className="mt-3 flex justify-between gap-2 text-sm font-bold">
                <span>{fmt(L.storyCaption, { n: i + 1 })}</span>
                <span className="font-semibold text-muted">{i === 0 ? L.storyCity1 : L.storyCity2}</span>
              </figcaption>
            </figure>
          </div>
        ))}
      </div>

      <ul className="flex flex-wrap justify-center gap-2.5">
        {L.storyChecks.map((c) => (
          <li key={c} className="inline-flex items-center gap-2 rounded-full bg-highlight px-4 py-2.5 text-sm font-bold">
            {check}
            {c}
          </li>
        ))}
      </ul>
      <p className="-mt-3 text-center text-xs text-muted">{L.storyPermission}</p>

      <div className="flex flex-wrap items-center justify-between gap-6 rounded-2xl bg-gradient-to-br from-[#1e3264] to-[#2d46b9] p-6 sm:p-8">
        <div className="min-w-0 flex-[1_1_26rem]">
          <Suspense fallback={<h3 className="text-2xl font-black leading-tight sm:text-3xl">{L.storyAskTitle}</h3>}>
            <StoryAskTitle t={t} />
          </Suspense>
          <p className="mt-3 max-w-xl text-white/90">{L.storyAskBody}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/matches" prefetch={false} className="btn-primary">
            {L.checkCta}
          </Link>
          <CampaignLink href="/find" className="btn-ghost">
            {L.cta}
          </CampaignLink>
        </div>
      </div>
      <Link href="/how-it-works#why" prefetch={false} className="-mt-2 self-center rounded text-sm font-bold text-muted hover:text-white">
        {L.storyHow}
      </Link>
    </section>
  );
}

/** The ask's headline carries the number of pairs one yes short, once there are enough to show. */
async function StoryAskTitle({ t }: { t: Dict }) {
  const stats = await getMatchStats();
  const waiting = stats?.waiting ?? 0;
  return (
    <h3 className="text-2xl font-black leading-tight sm:text-3xl">
      {waiting >= STATS_MIN_SHOWN ? fmt(t.landing.storyAskTitleCount, { n: waiting.toLocaleString() }) : t.landing.storyAskTitle}
    </h3>
  );
}

/** "1.1 million", "250,000": rounded down, since the copy says "over". */
function roughly(n: number) {
  if (n >= 1_000_000) return `${Math.floor(n / 100_000) / 10} million`;
  if (n >= 10_000) return (Math.floor(n / 1_000) * 1_000).toLocaleString();
  return n.toLocaleString();
}

/**
 * "Is it real?": how many pairs of people agree on 9, 8 and 7 things, next to what fake cards
 * get by chance (lib/proof.ts), each split into pairs that are on each other's cards and one-way pairs
 * (most of Spotify's twins). Green dots only, no "out of": cards show different things, so there's no
 * one maximum. Only the top of the scale: below 7, real and fake cards look the same, which is the
 * point of showing the top. Each row shows what the fake cards got at that score, so the 7 row (which
 * fake cards reach too) reads honestly on its own. Shown once the cron has stored numbers and at least
 * one pair reaches 8 or 9: the point is "real cards get there, fake cards don't", which holds at any
 * count.
 */
async function Proof({ t }: { t: Dict }) {
  const p = await getProof();
  if (!p || p.pairs9 + p.pairs8 === 0) return null;
  // Numbers stored before the both-ways split have no both*: show the rows without it until the cron
  // refills them (within the hour).
  const split = typeof p.both9 === "number";
  // Numbers stored before the per-row fake counts have none: the rows show without them until the cron
  // refills them.
  const perRow = typeof p.decoy7 === "number";
  const all = [
    { score: PROOF_TOP, n: p.pairs9, both: p.both9, fake: p.decoy9 },
    { score: PROOF_TOP - 1, n: p.pairs8, both: p.both8, fake: p.decoy8 },
    { score: PROOF_TOP - 2, n: p.pairs7, both: p.both7, fake: p.decoy7 },
  ];
  // Start at the highest row real pairs reach: a highlighted "0 pairs" on top reads as a broken counter.
  const rows = all.slice(all.findIndex((r) => r.n > 0));
  const top = rows[0].score;
  return (
    <section
      className="rounded-2xl bg-elevated p-5 sm:p-8"
      // The same purple and green glows as the "is it real?" post, so the two read as one thing.
      style={{
        backgroundImage:
          "radial-gradient(70% 60% at 100% 0%, rgb(123 47 247 / 0.55), transparent 70%), radial-gradient(60% 55% at 0% 100%, rgb(30 215 96 / 0.22), transparent 70%)",
      }}
      aria-labelledby="proof-title"
    >
      <h2 id="proof-title" className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">
        {t.landing.proofTitle}
      </h2>
      <p className="mt-2 max-w-2xl text-muted">{t.landing.proofBody}</p>
      {/* Said up front, not in small print: when a stricter check ships, rows drop. */}
      <p className="mt-4 rounded-xl border-l-4 border-white bg-white/10 px-4 py-3 text-sm text-white/90">
        <b className="text-white">{t.landing.proofChangeTitle}</b> {t.landing.proofChangeBody}
      </p>
      <ul className="mt-5 space-y-2.5">
        {rows.map(({ score, n, both, fake }) => (
          <li
            key={score}
            className={`flex items-center gap-3 rounded-xl px-4 py-3 sm:gap-5 sm:px-5 ${
              score === top ? "bg-accent/10 ring-2 ring-accent" : "bg-white/5"
            }`}
          >
            <span className="w-10 shrink-0 text-xl font-black sm:w-12 sm:text-2xl">
              <span className="sr-only">{fmt(t.landing.proofRowLabel, { n: score })}</span>
              <span aria-hidden>{score}</span>
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span aria-hidden className="flex gap-1 sm:gap-1.5">
                {Array.from({ length: score }, (_, i) => (
                  <span key={i} className="h-2.5 w-2.5 rounded-full bg-accent sm:h-3.5 sm:w-3.5" />
                ))}
              </span>
              {split && (
                <span className="text-xs text-muted">
                  {fmt(t.landing.proofSplit, { both: both.toLocaleString(), one: (n - both).toLocaleString() })}
                </span>
              )}
            </span>
            <span className="shrink-0 text-right">
              <span className="text-xl font-black sm:text-2xl">{n.toLocaleString()}</span>{" "}
              <span className="text-xs text-muted">{n === 1 ? t.landing.proofPairsOne : t.landing.proofPairs}</span>
              {perRow && (
                <span className="block text-xs text-muted">
                  {fmt(t.landing.proofRowFake, { n: fake.toLocaleString() })}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-2xl text-sm text-white/90">
        {p.decoy8plus === 0
          ? fmt(t.landing.proofDecoyZero, { tries: roughly(p.decoyTries) })
          : fmt(t.landing.proofDecoy, { n: p.decoy8plus.toLocaleString(), tries: roughly(p.decoyTries) })}
      </p>
      <p className="mt-1 text-xs text-muted">{t.landing.proofUpdated}</p>
    </section>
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
 * Twin pairs found so far (and how many are perfect twins, both ways) and how many are waiting on a yes (that line sends people to their matches),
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
      {/* Twins checked by their own music, one-way or both: once there are enough, they replace the
          "on each other's cards" line, which only covers the rare both-ways pairs. */}
      {(stats.musicConfirmed ?? 0) >= STATS_MIN_SHOWN && (
        <StatLine icon="🎵">{fmt(t.landing.statsMusic, { n: stats.musicConfirmed!.toLocaleString() })}</StatLine>
      )}
      {found >= STATS_MIN_SHOWN && stats.perfectTwins > 0 && (stats.musicConfirmed ?? 0) < STATS_MIN_SHOWN && (
        <StatLine icon="💯">
          {stats.perfectTwins === 1
            ? t.landing.statsPerfectOne
            : fmt(t.landing.statsPerfect, { n: stats.perfectTwins.toLocaleString() })}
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
      {found >= STATS_MIN_SHOWN && (
        <p className="pl-7 text-xs font-normal text-white/75">
          {t.landing.statsNote}{" "}
          <Link href="/how-it-works" prefetch={false} className="rounded underline decoration-white/50 underline-offset-2 hover:decoration-white">
            {t.landing.statsNoteLink}
          </Link>
        </p>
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
