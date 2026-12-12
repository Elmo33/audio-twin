import Link from "next/link";
import { Suspense } from "react";
import { navigation } from "next/cache";
import { notFound } from "next/navigation";
import { confirmCousin, confirmTwin, notMyTwin, takeBackYes } from "../../actions";
import { Avatar } from "@/components/Avatar";
import { Dots } from "@/components/Dots";
import { ShareStory } from "@/components/ShareStory";
import { MusicCheck } from "@/components/MusicCheck";
import { buildCheck, getCheck, passed } from "@/lib/music-check";
import { candidateFor, currentUser, getConfirmations, getUserById } from "@/lib/data";
import { sql } from "@/lib/db";
import { fieldDetail } from "@/lib/format";
import { fmt, t, type Dict } from "@/lib/copy";
import { birthdayOff, byDot, matchDots, type Direction, type FieldResult } from "@/lib/match";
import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";
import { recordVisit, recordYesBacksSeen } from "@/lib/visits";
import { storyOpen } from "@/lib/policy";
import { getNotify } from "@/lib/notify";
import { ContactBox } from "@/components/ContactBox";
import { NotifyBox } from "@/components/NotifyBox";

export const metadata: Metadata = { title: "Match", robots: NOINDEX };

export const ensureStatic = "prefetch";

export default function MatchPage(props: PageProps<"/matches/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse bg-gradient-to-b from-[#14532d] to-base" />}>
      <Match params={props.params} />
    </Suspense>
  );
}

async function Match({ params }: { params: Promise<{ id: string }> }) {
  // Reads the session: waits for the click, so the links on /matches prefetch static output.
  await navigation();
  const { id } = await params;
  const user = await currentUser();
  if (!user) notFound();
  recordVisit(user.id);

  // From the list, or someone who said yes to this person from their own list (see candidateFor).
  const candidate = await candidateFor(user, id);
  if (!candidate) notFound();

  const [{ iConfirmed, theyConfirmed, mine, theirs }, other, notify, [storyOptin]] = await Promise.all([
    getConfirmations(user.id, id),
    getUserById(id),
    getNotify(user.id),
    sql<{ email: string }[]>`SELECT email FROM story_optins WHERE user_id = ${user.id} AND other_id = ${id}`,
  ]);
  const r = candidate.result;
  const both = iConfirmed && theyConfirmed;
  // The contact is on this page, so a "said yes back" email about it would be old news.
  if (both) recordYesBacksSeen(user.id);
  const cousins = both && (mine === "cousin" || theirs === "cousin");
  // Cousins means "not twins, but you share music", so it's only offered when the two cards share a
  // genre, an artist or the song (or they already asked). Age and star sign alone aren't shared taste,
  // and neither is the same top-artist count (see TASTE_FIELDS).
  const offerCousin = r.taste || theirs === "cousin";
  const tw = candidate.twin;
  const dots = matchDots(r);
  // The music check stands in for the open "real test" box on v2 cards (only the v2 policy covers
  // showing a card's artists and song among decoys), and needs both cards to be v2. Their card has to describe me, and I
  // take it after saying "that's my twin". One try: afterwards the result shows instead.
  const bothV2 = user.policy === 2 && other?.policy === 2;
  const checkable = bothV2 && (r.way === "theirs" || r.way === "both");
  const checked = checkable ? await getCheck(user.id, id) : null;
  const check = checkable && !checked && mine === "twin" ? await buildCheck(id, user.id, tw) : null;

  return (
    <div className="flex flex-col">
      <header className="bg-gradient-to-b from-[#14532d] to-base pb-6 pt-6 sm:pb-8 sm:pt-12">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 sm:flex-row sm:items-end sm:gap-6 sm:px-10">
          {/* Smaller on phones, so the yes/no below fits on the first screen. */}
          <span className="sm:hidden">
            <Avatar name={candidate.alias} size={64} />
          </span>
          <span className="hidden sm:inline-flex">
            <Avatar name={candidate.alias} size={144} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold">{r.perfect ? t.detail.perfectMatch : r.strong ? t.detail.twinMatch : t.detail.possibleTwin}</p>
            <h1 className="my-2 break-words text-5xl font-black tracking-tight sm:text-6xl">{candidate.alias}</h1>
            {r.way && <p className="mb-3 text-sm font-semibold text-accent">{t.detail.way[r.way]}</p>}
            <Dots dots={dots} size="lg" labelled />
            <p className="mt-2 text-sm text-muted">
              {fmt(dots.bad ? t.detail.summary : t.detail.summaryNoBad, { ok: dots.ok, bad: dots.bad })}
            </p>
            {/* all agree, but too little was compared for the score to say so (see FULL_EVIDENCE) */}
            {r.matched === r.compared && r.score < r.ratio && (
              <p className="mt-1 max-w-xl text-sm text-muted">{t.detail.thin}</p>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-3xl space-y-6 px-4 sm:px-10">
        {/* The decision comes first: it is what people open this page for. The gifted song sits just
            above it because it is the quickest proof; the field-by-field checks follow for anyone who
            wants the detail. */}
        {checked && (
          <section className={`rounded-xl p-6 ${passed(checked) ? "bg-gradient-to-br from-[#14532d] to-[#1ed760]/70" : "bg-elevated"}`}>
            <p className="text-xl font-black">{passed(checked) ? t.detail.musicCheck.passedTitle : t.detail.musicCheck.failedTitle}</p>
            <p className="mt-2 text-white/90">{passed(checked) ? t.detail.musicCheck.passedBody : t.detail.musicCheck.failedBody}</p>
          </section>
        )}
        {check && <MusicCheck otherId={id} check={check} />}
        {/* A v2 card's song is only ever shown inside the check (see /privacy). A v1 card's song is shown
            once both have said yes: before that, v1 promises a value is shown only when it matches.
            And only when their card describes me: otherwise the song is from someone else's library, and
            "if you're their twin, this song is in your library" reads as proof when it isn't (Viral songs
            sit on hundreds of cards, so a play-count coincidence is easy). */}
        {tw.gifted_song && other?.policy !== 2 && both && (r.way === "theirs" || r.way === "both") && (
          <section className="rounded-xl bg-gradient-to-br from-[#9a3412] to-[#ea580c] p-6">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/85">{t.detail.realTest}</p>
            <p className="mt-2 text-lg">
              {tw.gifted_plays ? fmt(t.detail.realTestBody, { n: tw.gifted_plays }) : t.detail.realTestBodyNoCount}
            </p>
            <p className="mt-3 break-words text-2xl font-black">{tw.gifted_song}</p>
            {tw.gifted_artist && <p className="text-white/90">{tw.gifted_artist}</p>}
          </section>
        )}

        <section className="rounded-xl bg-elevated p-6">
          {both ? (
            <Reveal
              t={t}
              cousins={cousins}
              contact={other?.contact ?? null}
              theyAdult={!!other?.is_adult}
              meAdult={user.is_adult}
            />
          ) : iConfirmed ? (
            <p className="text-lg">
              <span className="font-bold text-accent">{mine === "cousin" ? t.detail.youCousin : t.detail.youConfirmed}</span>{" "}
              {fmt(t.detail.waiting, { name: candidate.alias })}
            </p>
          ) : (
            <div className="space-y-5">
              <form action={confirmTwin.bind(null, id)} className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-lg font-bold">{t.detail.isThis}</p>
                  <p className="text-sm text-muted">
                    {theirs === "twin" ? `${t.detail.theyAlready} ` : ""}
                    {t.detail.unlockNote}
                  </p>
                </div>
                <button className="btn-primary">{t.detail.confirmBtn}</button>
              </form>
              {offerCousin && (
                <form
                  action={confirmCousin.bind(null, id)}
                  className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5"
                >
                  <div>
                    <p className="font-bold">{t.detail.cousinTitle}</p>
                    <p className="text-sm text-muted">
                      {theirs === "cousin" ? `${t.detail.theyCousin} ` : ""}
                      {t.detail.cousinNote}
                    </p>
                  </div>
                  <button className="btn-ghost">{t.detail.cousinBtn}</button>
                </form>
              )}
            </div>
          )}
          {iConfirmed && !both && (
            // A yes is one tap, so it needs its own way back: "not my twin" also undoes it, but reads
            // as hiding the person, which isn't what a mistap wants.
            <form
              action={takeBackYes.bind(null, id)}
              className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/10 pt-4"
            >
              <button className="rounded text-sm font-bold underline underline-offset-2 hover:text-accent">
                ↩ {t.detail.undoBtn}
              </button>
              <span className="text-xs text-muted">{t.detail.undoNote}</span>
            </form>
          )}
          {both && (
            // After both said yes the contacts are out, so this is tucked away and says what it can't undo.
            <details className="mt-5 border-t border-white/10 pt-4 text-sm">
              <summary className="cursor-pointer rounded text-muted hover:text-white">{t.detail.mistakeAsk}</summary>
              <p className="mt-2 max-w-xl text-muted">{fmt(t.detail.mistakeBody, { name: candidate.alias })}</p>
              <form action={takeBackYes.bind(null, id)} className="mt-3">
                <button className="rounded font-bold text-danger underline underline-offset-2 hover:text-danger/80">
                  ✕ {t.detail.mistakeBtn}
                </button>
              </form>
            </details>
          )}
          {!both && (
            // The last answer in the box: small, so it isn't hit instead of the yes, but red so it's found.
            // A misclick is undoable from the "Hidden" list on /matches.
            <form
              action={notMyTwin.bind(null, id)}
              className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${iConfirmed ? "mt-3" : "mt-5 border-t border-white/10 pt-4"}`}
            >
              <button className="rounded text-sm font-bold text-danger underline underline-offset-2 hover:text-danger/80">
                ✕ {t.detail.notTwinBtn}
              </button>
              <span className="text-xs text-muted">{t.detail.notTwinNote}</span>
            </form>
          )}
        </section>

        {/* Said yes without a contact on the card: the other person would unlock nothing. Asked here,
            when it matters, since most people skip the field on the form. */}
        {iConfirmed && !user.contact && (
          <ContactBox
            title={fmt(both ? t.contactBox.bothTitle : t.contactBox.waitingTitle, { name: candidate.alias })}
            body={fmt(both ? t.contactBox.bothBody : t.contactBox.waitingBody, { name: candidate.alias })}
            adult={user.is_adult}
          />
        )}
        {/* Waiting on their answer with match emails off: the yes back would go unseen. */}
        {iConfirmed && !both && (!notify || notify.source === "contact_once") && (
          <section className="rounded-xl bg-elevated px-6 pb-6 pt-2">
            <NotifyBox
              title={t.detail.notifyTitle}
              current={notify?.email ?? null}
              once={notify?.source === "contact_once"}
              policy={user.policy}
              news={notify?.news ?? false}
            />
          </section>
        )}

        {r.perfect && (
          <section className="rounded-xl bg-gradient-to-br from-[#14532d] via-[#1ed760]/60 to-[#ff6ad5]/50 p-6">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/90">{t.detail.perfectMatch}</p>
            <p className="mt-2 text-2xl font-black">{t.detail.perfectTitle}</p>
            <p className="mt-2 text-white/90">{t.detail.perfectBody}</p>
          </section>
        )}
        <Block t={t} title={t.detail.connected} subtitle={t.detail.connectedSub} fields={byDot(r.connection)} />
        <DirectionBlock t={t} title={t.detail.mineVsThem} d={r.mineToThem} used={r.used.includes("mine")} note={t.detail.otherCard} />
        <DirectionBlock
          t={t}
          title={t.detail.theirsVsMe}
          d={r.theirsToMe}
          used={r.used.includes("theirs")}
          note={t.detail.otherCardTheirs}
        />
        {birthdayOff(r) && <p className="text-sm text-muted">{t.detail.birthdayHint}</p>}

        {storyOpen(user.policy, mine, both) && (
          <ShareStory
            otherId={id}
            perfect={r.perfect && !cousins}
            waitingFor={both ? null : candidate.alias}
            adult={user.is_adult}
            saved={storyOptin?.email ?? null}
          />
        )}

        <Link href="/matches" className="inline-block rounded text-sm font-bold text-muted hover:text-white">
          {t.detail.back}
        </Link>
      </div>
    </div>
  );
}

function Reveal({
  t,
  cousins,
  contact,
  theyAdult,
  meAdult,
}: {
  t: Dict;
  cousins: boolean;
  contact: string | null;
  theyAdult: boolean;
  meAdult: boolean;
}) {
  if (!meAdult || !theyAdult) {
    return (
      <p className="text-lg">
        <span className="font-bold text-accent">{cousins ? t.detail.itsCousins : t.detail.itsMatch}</span> {t.detail.adultOnly}
      </p>
    );
  }
  return (
    <div className="animate-[fadeIn_.5s_ease-out] text-center">
      <p className="text-sm font-bold uppercase tracking-[0.2em] text-accent">
        {cousins ? t.detail.cousinsConfirmed : t.detail.confirmed}
      </p>
      <p className="mt-3 break-words text-3xl font-black">{contact ?? t.detail.noContact}</p>
      <p className="mt-2 text-sm text-muted">{contact ? t.detail.sayHi : t.detail.noContactHint}</p>
    </div>
  );
}

function DirectionBlock({ t, title, d, used, note }: { t: Dict; title: string; d: Direction; used: boolean; note: string }) {
  const location: FieldResult = {
    key: "loc",
    weight: 0,
    ok: d.inRadius,
    detail: d.distanceKm != null ? fmt(t.detail.kmAway, { km: Math.round(d.distanceKm) }) : undefined,
  };
  // A card that isn't about them is shown faded with only why it doesn't count: no rows. A lone red
  // location row read as "I filled my location in wrong", when the card is simply about someone else.
  if (!used) {
    return (
      <section className="opacity-60">
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="text-sm text-muted">{note}</p>
      </section>
    );
  }
  return <Block t={t} title={title} fields={byDot([location, ...d.fields])} />;
}

function Block({ t, title, subtitle, fields }: { t: Dict; title: string; subtitle?: string; fields: FieldResult[] }) {
  return (
    <section>
      <h2 className="text-xl font-bold">{title}</h2>
      {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
      {fields.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{t.detail.nothing}</p>
      ) : (
        <ul className="mt-3 divide-y divide-white/5 rounded-xl bg-elevated">
          {fields.map((f) => (
            <li key={f.key} className="flex items-center justify-between gap-4 px-4 py-3">
              <span className="flex items-center gap-3">
                <span
                  aria-hidden
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                    f.ok ? "bg-accent text-black" : f.bonus ? "bg-white/10 text-muted" : "bg-danger/20 text-danger"
                  }`}
                >
                  {f.ok ? "✓" : f.bonus ? "–" : "✕"}
                </span>
                <span className="font-semibold">{t.detail.fields[f.key] ?? f.key}</span>
              </span>
              {/* values are only revealed when they match, so nobody can fish for answers */}
              <span className="truncate text-sm text-muted">{f.ok ? fieldDetail(t, f) : f.bonus ? t.detail.notShared : t.detail.noMatch}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
