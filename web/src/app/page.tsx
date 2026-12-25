import type { Metadata } from "next";
import Link from "next/link";
import { HOME_DESCRIPTION, HOME_TITLE, SITE_NAME, publicPage } from "@/lib/seo";
import { CampaignLink } from "@/components/CampaignLink";
import { JsonLd } from "@/components/JsonLd";
import { PhoneShot } from "@/components/PhoneShot";
import { fmt, t, type Dict } from "@/lib/copy";
import { INSTAGRAM_URL, PUBLIC_ORIGIN, REPO_URL, X_URL } from "@/lib/site";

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

const TILE_COLORS = [
  "from-[#1e3264] to-[#2d46b9]",
  "from-[#0d73ec] to-[#1ed760]",
  "from-[#e13300] to-[#f59b23]",
  "from-[#7b2ff7] to-[#c23cc9]",
];

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-16 px-4 pb-8 pt-4 sm:px-5 sm:pt-6">
      <JsonLd data={SITE_LD} />
      <Ending t={t} />
      <TwinStory t={t} />
    </div>
  );
}

/**
 * The main view once Wrapped season is over: what happened, then the maker's ask. The numbers are
 * fixed totals (see lib/copy.ts), so this page never waits on the database.
 */
function Ending({ t }: { t: Dict }) {
  const L = t.landing;
  return (
    <section>
      <p className="text-sm font-bold uppercase tracking-[0.2em] text-muted">{L.endEyebrow}</p>
      <h1 className="mt-2 text-6xl font-black leading-[0.92] tracking-tight sm:text-8xl">{L.endTitle}</h1>
      <ul className="mt-7 grid grid-cols-2 gap-3 md:grid-cols-4">
        {L.endTotals.map(({ n, d }, i) => (
          <li key={d} className={`flex min-h-36 flex-col justify-between rounded-2xl bg-gradient-to-br ${TILE_COLORS[i]} p-4 sm:min-h-44 sm:p-5`}>
            <span className="text-3xl font-black tracking-tight sm:text-4xl">{n}</span>
            <span className="text-sm font-bold leading-snug text-white/95">{d}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid gap-8 overflow-hidden rounded-2xl bg-gradient-to-br from-[#7b2ff7] via-[#c23cc9] to-[#ff6a3d] px-5 pt-8 sm:px-10 sm:pt-12 md:grid-cols-[1fr_260px] md:gap-12">
        <div className="md:pb-12">
          <h2 className="text-4xl font-black leading-[0.98] tracking-tight sm:text-5xl">{L.helpTitle}</h2>
          <p className="mt-4 max-w-lg text-lg text-white/95">{L.helpBody}</p>
          <Link href="/lezgo" className="btn mt-6 bg-white text-lg text-black hover:bg-white/85">
            {L.helpCta}
          </Link>
          <p className="mt-5 text-sm text-white/90">
            {L.stillOpen}{" "}
            <Link href="/matches" prefetch={false} className="rounded font-bold underline underline-offset-2">
              {L.stillCheck}
            </Link>{" "}
            {L.stillOr}{" "}
            <CampaignLink href="/find" className="rounded font-bold underline underline-offset-2">
              {L.stillAdd}
            </CampaignLink>
            .
          </p>
        </div>
        <div className="mx-auto h-64 w-60 overflow-hidden md:h-auto md:max-h-96 md:w-full">
          <PhoneShot src="/lezgo/plan.webp" alt={L.helpAlt} />
        </div>
      </div>
    </section>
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
 * The proof people ask for: a real pair, side by side.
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

      <Link href="/how-it-works#why" prefetch={false} className="-mt-2 self-center rounded text-sm font-bold text-muted hover:text-white">
        {L.storyHow}
      </Link>
    </section>
  );
}
