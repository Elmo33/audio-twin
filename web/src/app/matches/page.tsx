import Link from "next/link";
import { Suspense } from "react";
import { navigation } from "next/cache";
import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";
import { INSTAGRAM_URL } from "@/lib/site";
import { COUSIN_MIN_RATIO, matchDots } from "@/lib/match";
import { getMatchStats } from "@/lib/stats";
import { Avatar } from "@/components/Avatar";
import { CopyButton } from "@/components/CopyButton";
import { Dots } from "@/components/Dots";
import { HasCardFlag } from "@/components/HasCardFlag";
import { LegacyCardHop } from "@/components/LegacyCardHop";
import { PartnerFlag } from "@/components/PartnerFlag";
import { PartnerEquals } from "@/components/PartnerEquals";
import { equalsOn, partnerAgeOk } from "@/lib/partners";
import { SaveLinkBanner } from "@/components/SaveLinkBanner";
import { ShareSearch } from "@/components/ShareSearch";
import { pickTwinCard } from "@/lib/share";
import { confirmedWithMe, currentUser, findCandidates, getProfiles, hiddenForAge, waitingOnMe, type Candidate } from "@/lib/data";
import { fmt, t, type Dict } from "@/lib/copy";
import { getHidden } from "@/lib/pairs";
import { ageOk } from "@/lib/validate";
import { getNotify } from "@/lib/notify";
import { NotifyBox } from "@/components/NotifyBox";
import { ContactBox } from "@/components/ContactBox";
import { goBackTo60, showAgain } from "../actions";
import { KeepCard } from "@/components/KeepCard";
import { keptCard } from "@/lib/policy";
import { cardCookieMaxAge } from "@/lib/session-flag";
import { recordVisit, recordYesBacksSeen } from "@/lib/visits";

export const metadata: Metadata = { title: "My twin matches", robots: NOINDEX };

// Keeps the App Shell and link prefetches static, so a later change can't make every page view run this route again.
export const ensureStatic = "prefetch";

export default function MatchesPage() {
  return (
    <Suspense fallback={<HeaderSkeleton />}>
      <Matches />
    </Suspense>
  );
}

// Below this, a number reads as an empty site, so the box keeps its wording without one.
const COME_BACK_MIN_COUNT = 5;

async function Matches() {
  // Everything below reads the session, so it waits for the click. Prefetches of /matches (the header
  // links to it from every page) are then served from static output instead of running this per page view.
  await navigation();
  const user = await currentUser();
  if (!user) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-6 px-5 py-24 text-center">
        <h1 className="text-3xl font-black">{t.matches.noSearchTitle}</h1>
        <p className="text-muted">{t.matches.noSearchBody}</p>
        <Link href="/find" className="btn-primary">
          {t.landing.cta}
        </Link>
        {/* Cards saved before the domain move are brought over automatically, once per browser. */}
        <LegacyCardHop />
        <p className="mt-4 border-t border-white/10 pt-6 text-sm text-muted">{t.matches.legacyFallback}</p>
      </div>
    );
  }

  const own = await getProfiles(user.id);
  if (own && hiddenForAge(own)) {
    // A card under 18 (its own age or the twin's) is kept but out of matching. Explain, and offer
    // the two ways out: fix a mistyped age (which brings the card back) or delete it.
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-6 px-5 py-24 text-center">
        <h1 className="text-3xl font-black">{t.matches.underAgeTitle}</h1>
        <p className="text-muted">{!ageOk(own.me.age) ? t.matches.underAgeBodyMe : t.matches.underAgeBodyTwin}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/find" className="btn-primary">
            {t.matches.underAgeFix}
          </Link>
          <Link href="/delete" className="btn-ghost">
            {t.matches.underAgeDelete}
          </Link>
        </div>
      </div>
    );
  }

  recordVisit(user.id);
  const [candidates, mine, stats, hiddenPeople, notify, kept, waiting, confirmed] = await Promise.all([
    findCandidates(user),
    getProfiles(user.id),
    getMatchStats(),
    getHidden(user.id),
    getNotify(user.id),
    keptCard(user.id),
    waitingOnMe(user),
    confirmedWithMe(user),
  ]);
  // They're listed first on this page, so there's nothing left for an email to say.
  if (confirmed.length > 0) recordYesBacksSeen(user.id);
  const cookieAge = cardCookieMaxAge(user.policy);
  const perfect = candidates.filter((c) => c.result.perfect);
  const twins = candidates.filter((c) => c.result.strong && !c.result.perfect);
  const possible = candidates.filter((c) => !c.result.strong);
  // Matches under 50% share too little to lead with: they wait behind a toggle (same bar as audio cousins).
  const close = possible.filter((c) => c.result.score >= COUSIN_MIN_RATIO);
  const weak = possible.filter((c) => c.result.score < COUSIN_MIN_RATIO);
  // Possible twins come in two kinds: my card fits them better, or theirs fits me better (the card
  // scoring leans on, see MatchResult.used). They mean different things, so they're listed apart.
  const theirsFits = (c: Candidate) => (c.result.way ? c.result.way === "theirs" : c.result.used[0] === "theirs");
  const [closeMine, closeTheirs] = [close.filter((c) => !theirsFits(c)), close.filter(theirsFits)];
  const [weakMine, weakTheirs] = [weak.filter((c) => !theirsFits(c)), weak.filter(theirsFits)];
  const twinCardCity = mine?.twin.city?.name ?? null;
  const twinCard = pickTwinCard(mine?.twin);
  // No music field on my own card: a twin match can then only come through the artist hop (see
  // MUSIC_FIELDS in match.ts), so point back to the form. Not shown once any of them is filled in.
  const noMusic = !!mine && !mine.twin.genre && !mine.twin.song && mine.twin.shared_artists == null && mine.twin.shared_songs == null;
  const musicNudge = noMusic && (
    <section className="rounded-xl border border-[#facc15]/50 bg-[#facc15]/10 p-5 sm:p-6">
      <h2 className="text-lg font-bold">{t.matches.musicNudgeTitle}</h2>
      <p className="mt-1 max-w-2xl text-white/90">{t.matches.musicNudgeBody}</p>
      <Link href="/find" className="btn-primary mt-4 inline-block">
        {t.matches.musicNudgeCta}
      </Link>
    </section>
  );
  // findCandidates sorts strong matches first, then by score, so the first one is the closest.
  const best = candidates[0];
  const bestDots = best && matchDots(best.result);

  // 18+ only (ticked 18+, or own age 18 or more).
  const partnerOk = partnerAgeOk(user.is_adult, mine?.me.age);
  const partner = partnerOk && equalsOn() && <PartnerEquals />;

  // Pairs where both said yes: the contact is unlocked. Until now this page didn't show them at all,
  // so someone sent here by "your twin said yes back" found the same list as before.
  const confirmedList = confirmed.length > 0 && (
    <section className="rounded-xl border border-accent bg-accent/10 p-5 sm:p-6">
      <h2 className="text-lg font-bold">{t.matches.confirmedTitle}</h2>
      <p className="mt-1 max-w-2xl text-sm text-white/90">{t.matches.confirmedSub}</p>
      <ul className="mt-3 divide-y divide-white/10">
        {confirmed.map((w) => (
          <li key={w.id}>
            <Link
              href={`/matches/${w.id}`}
              prefetch={false}
              className="flex items-center justify-between gap-4 rounded py-3 hover:bg-white/5"
            >
              <span className="flex min-w-0 items-center gap-3">
                <Avatar name={w.alias} size={40} />
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-semibold">{w.alias}</span>
                    {w.fresh && (
                      <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs font-extrabold uppercase tracking-wide text-black">
                        {t.matches.confirmedNew}
                      </span>
                    )}
                  </span>
                  <span className="block text-sm text-white/80">
                    {w.fresh ? t.matches.confirmedBack : w.kind === "cousin" ? t.matches.confirmedCousin : t.matches.confirmedTwin}
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-sm font-bold text-accent">{t.matches.confirmedOpen} ›</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );

  // People who said yes to this user and wait on their answer. A match email sends them here, and most
  // of these picked them from their own list (one-way), so they may be in no section below: list them first.
  const waitingList = waiting.length > 0 && (
    <section className="rounded-xl border border-accent/40 bg-elevated p-5 sm:p-6">
      <h2 className="text-lg font-bold">{t.matches.waitingTitle}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">{t.matches.waitingSub}</p>
      <ul className="mt-3 divide-y divide-white/5">
        {waiting.map((w) => (
          <li key={w.id}>
            <Link
              href={`/matches/${w.id}`}
              prefetch={false}
              className="flex items-center justify-between gap-4 rounded py-3 hover:bg-white/5"
            >
              <span className="flex min-w-0 items-center gap-3">
                <Avatar name={w.alias} size={40} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{w.alias}</span>
                  <span className="block text-sm text-muted">{w.kind === "cousin" ? t.matches.waitingCousin : t.matches.waitingTwin}</span>
                </span>
              </span>
              <span className="shrink-0 text-sm font-bold text-accent">{t.matches.waitingOpen} ›</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );

  // No contact on the card: a twin who says yes would unlock nothing. Most people skip the field on
  // the form, so it's asked again here, where the matches make the reason plain.
  const contactAsk = !user.contact && (
    <ContactBox title={t.contactBox.listTitle} body={t.contactBox.listBody} adult={user.is_adult} />
  );
  // Match emails are the one thing that brings people back, so until they're on, the box that offers
  // them sits near the top instead of under the lists.
  const emailsOff = !notify || notify.source === "contact_once";

  // People this user said aren't their twin, with an undo. Folded away: it's a safety net, not a list.
  const hidden = hiddenPeople.length > 0 && (
    <details className="group">
      <summary className="cursor-pointer list-none rounded text-sm font-bold text-muted marker:hidden hover:text-white">
        <span className="mr-2 inline-block transition-transform group-open:rotate-90">›</span>
        {fmt(t.matches.hiddenToggle, { n: hiddenPeople.length })}
      </summary>
      <p className="mt-2 text-sm text-muted">{t.matches.hiddenNote}</p>
      <ul className="mt-3 divide-y divide-white/5 rounded-xl bg-elevated">
        {hiddenPeople.map((h) => (
          <li key={h.id} className="flex items-center justify-between gap-4 px-4 py-2">
            <span className="flex min-w-0 items-center gap-3">
              <Avatar name={h.alias} size={32} />
              <span className="truncate text-sm font-semibold">{h.alias}</span>
            </span>
            <form action={showAgain.bind(null, h.id)}>
              <button className="btn-ghost px-3 py-1 text-sm">{t.matches.showAgain}</button>
            </form>
          </li>
        ))}
      </ul>
    </details>
  );

  const privateLink = (
    // Most people submit once and never return, so this doubles as the reason to come back.
    <section className="rounded-xl border border-[#ff6ad5]/30 bg-elevated p-5 sm:p-6">
      <h2 className="text-lg font-bold">{t.matches.comeBackTitle}</h2>
      <p className="mt-1 max-w-xl">
        {stats && stats.waiting >= COME_BACK_MIN_COUNT
          ? fmt(t.matches.comeBackBodyCount, { n: stats.waiting.toLocaleString() })
          : t.matches.comeBackBody}
      </p>
      <NotifyBox current={notify?.email ?? null} once={notify?.source === "contact_once"} policy={user.policy} news={notify?.news ?? false} />
      {/* One quiet line: the strip at the top asks first, and goes away once the link is copied. */}
      <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
        {t.matches.privateLine}
        <CopyButton
          path={`/r/${user.token}`}
          label={t.matches.copyPrivate}
          copiedLabel={t.matches.copied}
          className="rounded font-bold text-white underline hover:text-accent"
        />
      </p>
    </section>
  );

  return (
    <div className="flex flex-col">
      <HasCardFlag maxAge={cookieAge} />
      <PartnerFlag eligible={partnerOk} maxAge={cookieAge} />
      {candidates.length === 0 ? (
        <div className="mx-auto w-full max-w-xl space-y-6 px-4 pb-6 pt-8 sm:px-5 sm:pt-12">
          <SaveLinkBanner path={`/r/${user.token}`} />
          <KeepCard policy={user.policy} />
          {confirmedList}
          {waitingList}
          <section className="rounded-2xl bg-gradient-to-br from-[#3b1d6e] via-[#7b2ff7] to-[#c23cc9] p-6 sm:p-8">
            <p aria-hidden className="text-4xl">✓</p>
            <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">{t.matches.savedTitle}</h1>
            <p className="mt-2 text-lg">{t.matches.savedBody}</p>
            <p className="mt-4 text-sm text-white/85">{t.matches.savedHint}</p>
            <div className="mt-6">
              <ShareSearch twinCard={twinCard} />
            </div>
          </section>
          {contactAsk}
          {emailsOff && privateLink}
          {musicNudge}
          {hidden}
          {!emailsOff && privateLink}
          {partner}
        </div>
      ) : (
        <>
          {/* side padding inside the max width, as in the content below, so both line up */}
          <header className="bg-gradient-to-b from-[#3b1d6e] to-base pb-8 pt-4 sm:pt-6">
            {/* Inside the header, so the gradient runs from the top instead of starting under the strip. */}
            <div className="mx-auto mb-6 w-full max-w-5xl px-4 empty:hidden sm:px-10">
              <SaveLinkBanner path={`/r/${user.token}`} />
            </div>
            <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pt-2 sm:flex-row sm:items-end sm:gap-6 sm:px-10">
              {/* The best score leads, not the count: people come to find one twin, and a small list reads as an empty site. */}
              {/* Dots, not a percentage: three agreeing fields read as three green dots out of twelve, not 100%. */}
              {/* Count beside the dots, not under them: keeps the tile about as tall as the title next to it. */}
              {/* Opens the match it scores, like the spotlight below does. */}
              <Link
                href={`/matches/${best.id}`}
                className={`flex w-fit shrink-0 gap-4 rounded-xl bg-elevated p-4 shadow-2xl ring-2 transition hover:bg-white/10 ${
                  best.result.strong ? "ring-accent" : "ring-white/15 hover:ring-white/40"
                }`}
              >
                <Dots dots={bestDots} size="lg" labelled stacked />
                <span className="flex flex-col justify-between border-l border-white/10 pl-4">
                  <span>
                    <span className="block text-4xl font-black leading-none">{bestDots.ok}</span>
                    <span className="block text-sm font-bold">{t.dots.match}</span>
                    <span className="block text-xs text-muted">
                      {bestDots.bad ? fmt(t.dots.off, { n: bestDots.bad }) : t.dots.nothingOff}
                    </span>
                  </span>
                  <span className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wider text-white/85">
                    {t.matches.bestLabel}
                  </span>
                </span>
              </Link>
              <div className="min-w-0">
                <h1 className="my-2 text-5xl font-black tracking-tight sm:text-7xl">{t.matches.title}</h1>
                <p className="text-sm text-muted">
                  <span className="font-bold text-white">{user.alias}</span> ·{" "}
                  {fmt(t.matches.summary, { twins: perfect.length + twins.length, possible: possible.length, city: twinCardCity ?? "—" })}
                </p>
              </div>
            </div>
          </header>
          <div className="mx-auto w-full max-w-5xl space-y-8 px-4 sm:px-10">
            <KeepCard policy={user.policy} />
            {confirmedList}
            {waitingList}
            <Spotlight t={t} c={best} share={<ShareSearch twinCard={twinCard} variant="ghost" />} />
            {contactAsk}
            {emailsOff && privateLink}
            {musicNudge}
            {/* A found twin's spotlight carries no share button, so it stays here for them. */}
            {best.result.strong && <ShareSearch twinCard={twinCard} variant="ghost" />}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <DotsLegend t={t} />
              <Link href="/how-it-works#why" prefetch={false} className="rounded text-xs font-bold text-muted underline hover:text-white">
                {t.matches.howLink}
              </Link>
            </div>
            {perfect.length > 0 && <Section t={t} title={t.matches.perfect} items={perfect} offset={0} />}
            {twins.length > 0 && <Section t={t} title={t.matches.twins} items={twins} offset={perfect.length} />}
            {closeMine.length > 0 && (
              <Section
                t={t}
                title={t.matches.possibleMine}
                subtitle={t.matches.possibleMineSub}
                items={closeMine}
                offset={perfect.length + twins.length}
              />
            )}
            {closeTheirs.length > 0 && (
              <Section
                t={t}
                title={t.matches.possibleTheirs}
                subtitle={t.matches.possibleTheirsSub}
                items={closeTheirs}
                offset={perfect.length + twins.length + closeMine.length}
              />
            )}
            {weak.length > 0 && (
              <details className="group">
                <summary className="cursor-pointer list-none rounded font-bold text-muted marker:hidden hover:text-white">
                  <span className="mr-2 inline-block transition-transform group-open:rotate-90">›</span>
                  {weak.length === 1 ? t.matches.weakToggleOne : fmt(t.matches.weakToggle, { n: weak.length })}
                </summary>
                <div className="mt-4 space-y-8">
                  {weakMine.length > 0 && (
                    <Section
                      t={t}
                      title={t.matches.possibleMine}
                      subtitle={t.matches.possibleMineSub}
                      items={weakMine}
                      offset={perfect.length + twins.length + close.length}
                    />
                  )}
                  {weakTheirs.length > 0 && (
                    <Section
                      t={t}
                      title={t.matches.possibleTheirs}
                      subtitle={t.matches.possibleTheirsSub}
                      items={weakTheirs}
                      offset={perfect.length + twins.length + close.length + weakMine.length}
                    />
                  )}
                </div>
              </details>
            )}
            {hidden}
            {!emailsOff && privateLink}
            {partner}
            {/* A public call for stories: links out to Instagram DMs, so the site stores nothing new. */}
            {INSTAGRAM_URL && (
              <p className="text-center text-sm text-muted">
                {t.matches.storyCall}{" "}
                <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="rounded font-bold text-white underline">
                  {t.matches.storyCallCta}
                </a>
              </p>
            )}
          </div>
        </>
      )}

      <div className="mx-auto mt-6 flex w-full max-w-5xl flex-wrap gap-6 border-t border-white/10 px-4 pt-6 text-sm text-muted sm:px-10">
        <Link href="/find" className="rounded hover:text-white">
          {t.matches.edit}
        </Link>
        <Link href="/delete" className="rounded hover:text-danger">{t.matches.delete}</Link>
        {/* Taking "Keep looking for my twin" back is as easy as giving it (GDPR Art. 7(3)). */}
        {kept && (
          <form action={goBackTo60} className="w-full text-xs sm:ml-auto sm:w-auto">
            {t.keep.keptLine} ·{" "}
            <button className={`rounded underline ${kept.old ? "hover:text-danger" : "hover:text-white"}`}>
              {kept.old ? t.keep.goBackOld : t.keep.goBack}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function Section({
  t,
  title,
  subtitle,
  items,
  offset,
}: {
  t: Dict;
  title: string;
  subtitle?: string;
  items: Candidate[];
  offset: number;
}) {
  return (
    <section>
      <h2 className={`text-2xl font-bold ${subtitle ? "" : "mb-2"}`}>{title}</h2>
      {subtitle && <p className="mb-3 mt-1 max-w-2xl text-sm text-muted">{subtitle}</p>}
      <div className="grid grid-cols-[2rem_1fr_auto] gap-x-4 border-b border-white/10 px-3 pb-2 text-xs uppercase tracking-wider text-muted sm:grid-cols-[2rem_1fr_1fr_auto]">
        <span>#</span>
        <span>{t.matches.colListener}</span>
        <span className="hidden sm:block">{t.matches.colMatching}</span>
        <span>{t.matches.colScore}</span>
      </div>
      <ol className="mt-2">
        {items.map((c, i) => {
          const r = c.result;
          const hits = [
            ...r.connection,
            ...(r.used.includes("mine") ? r.mineToThem.fields : []),
            ...(r.used.includes("theirs") ? r.theirsToMe.fields : []),
          ]
            .filter((f) => f.ok)
            .map((f) => t.detail.fields[f.key] ?? f.key);
          const tags = [...new Set(hits)].slice(0, 4);
          // Next to their city, a plain "km" means how far they live from my card's city. When their
          // card is the one that fits, the distance is from their card's city to me: say so.
          const viaTheirs = r.used[0] === "theirs";
          const km = (viaTheirs ? r.theirsToMe : r.mineToThem).distanceKm;
          const dots = matchDots(r);
          return (
            <li key={c.id}>
              <Link
                href={`/matches/${c.id}`}
                className="group grid grid-cols-[2rem_1fr_auto] items-center gap-x-4 rounded-md px-3 py-2 hover:bg-white/10 sm:grid-cols-[2rem_1fr_1fr_auto]"
              >
                <span className="text-muted group-hover:hidden">{offset + i + 1}</span>
                <span aria-hidden className="hidden text-accent group-hover:inline">▶</span>
                <span className="flex min-w-0 items-center gap-3">
                  <Avatar name={c.alias} size={44} />
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className={`block truncate font-semibold ${r.strong ? "text-accent" : ""}`}>{c.alias}</span>
                    <span className="block truncate text-sm text-muted">
                      {c.me.city?.name}
                      {km != null && ` · ${fmt(viaTheirs ? t.matches.kmTheirCard : t.matches.km, { km: Math.round(km) })}`}
                      {r.perfect && ` · ${t.matches.perfectTag}`}
                    </span>
                    <Dots dots={dots} />
                  </span>
                </span>
                <span className="hidden flex-wrap gap-1 sm:flex">
                  {tags.map((tag) => (
                    <span key={tag} className="rounded-full bg-white/10 px-2 py-0.5 text-xs">
                      {tag}
                    </span>
                  ))}
                </span>
                <span className="text-right">
                  <span className="block text-xl font-black leading-none">{dots.ok}</span>
                  <span className="block text-xs text-muted">{t.dots.match}</span>
                  {dots.bad > 0 && (
                    <span className="block text-xs font-bold text-danger">{fmt(t.dots.off, { n: dots.bad })}</span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** What the dots mean, once above the lists. */
function DotsLegend({ t }: { t: Dict }) {
  const item = (dot: React.ReactNode, label: string) => (
    <span className="flex items-center gap-1.5">
      {dot}
      {label}
    </span>
  );
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
      {item(<span aria-hidden className="h-2.5 w-2.5 rounded-full bg-accent" />, t.dots.legendOk)}
      {item(
        <span aria-hidden className="flex h-2.5 w-2.5 items-center justify-center rounded-full bg-danger text-[7px] font-black leading-none text-[#2a0b0f]">
          ✕
        </span>,
        t.dots.legendBad,
      )}
      {item(<span aria-hidden className="h-3 w-px bg-white/30" />, t.dots.legendGroups)}
    </p>
  );
}

function Spotlight({ t, c, share }: { t: Dict; c: Candidate; share: React.ReactNode }) {
  const r = c.result;
  const dots = matchDots(r);
  const [title, body] = r.perfect
    ? [t.matches.spotlightPerfect, t.matches.spotlightPerfectBody]
    : r.strong
    ? [t.matches.spotlightTwin, t.matches.spotlightTwinBody]
    : r.score >= COUSIN_MIN_RATIO
      ? [t.matches.spotlightClose, t.matches.spotlightCloseBody]
      : [t.matches.spotlightFar, t.matches.spotlightFarBody];
  return (
    <section
      className={`rounded-xl p-5 sm:p-6 ${
        r.strong
          ? "bg-gradient-to-br from-[#14532d] to-[#1ed760]/40"
          : "border border-white/10 bg-gradient-to-br from-[#2a2140] to-[#3b1d6e]"
      }`}
    >
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/85">{title}</p>
      {/* a match under 50% isn't put forward: the list keeps it behind the "weaker matches" toggle */}
      {(r.strong || r.score >= COUSIN_MIN_RATIO) && (
        <Link
          href={`/matches/${c.id}`}
          className="mt-3 flex items-center gap-4 rounded-lg p-2 -m-2 hover:bg-white/10"
        >
          <Avatar name={c.alias} size={64} />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className={`block truncate text-xl font-black ${r.strong ? "text-accent" : ""}`}>{c.alias}</span>
            {c.me.city?.name && <span className="block truncate text-sm text-muted">{c.me.city.name}</span>}
            <Dots dots={dots} />
          </span>
          <span className="text-right">
            <span className="block text-3xl font-black sm:text-4xl">{dots.ok}</span>
            <span className="block text-xs text-white/85">{t.dots.match}</span>
            <span className="block text-xs font-bold text-white/85">{t.matches.spotlightCta}</span>
          </span>
        </Link>
      )}
      <p className="mt-4 max-w-2xl text-white/90">{body}</p>
      {/* No twin yet: sharing is how they get here, so the button sits with the line that says so. */}
      {!r.strong && <div className="mt-4">{share}</div>}
    </section>
  );
}

function HeaderSkeleton() {
  return (
    <div className="bg-gradient-to-b from-[#3b1d6e] to-base pb-8 pt-12">
      <div className="mx-auto flex max-w-5xl items-end gap-6 px-4 sm:px-10">
        <div className="h-[116px] w-64 animate-pulse rounded-xl bg-white/10" />
        <div className="h-16 w-56 animate-pulse rounded bg-white/10" />
      </div>
    </div>
  );
}
