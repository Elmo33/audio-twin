import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { confirmTwin } from "../../actions";
import { Avatar } from "@/components/Avatar";
import { currentUser, findCandidates, getConfirmations, getUserById } from "@/lib/data";
import type { Direction, FieldResult } from "@/lib/match";

export default function MatchPage(props: PageProps<"/matches/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse bg-gradient-to-b from-[#14532d] to-base" />}>
      <Match params={props.params} />
    </Suspense>
  );
}

async function Match({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) notFound();

  const candidate = (await findCandidates(user)).find((c) => c.id === id);
  if (!candidate) notFound();

  const [{ iConfirmed, theyConfirmed }, other] = await Promise.all([
    getConfirmations(user.id, id),
    getUserById(id),
  ]);
  const r = candidate.result;
  const both = iConfirmed && theyConfirmed;
  const t = candidate.twin;

  return (
    <div className="flex flex-col">
      <header className="bg-gradient-to-b from-[#14532d] to-base px-5 pb-8 pt-12 sm:px-10">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 sm:flex-row sm:items-end">
          <Avatar name={candidate.alias} size={176} />
          <div>
            <p className="text-sm font-bold">{r.mutual ? "Mutual match" : "Possible twin"}</p>
            <h1 className="my-2 text-5xl font-black tracking-tight sm:text-6xl">{candidate.alias}</h1>
            <p className="text-sm text-muted">
              <span className="font-bold text-white">{Math.round(r.ratio * 100)}% match</span> · {r.matched}/
              {r.compared} fields agree
            </p>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-3xl space-y-6 px-5 sm:px-10">
        <Block title="How you're connected" subtitle="Should be identical on both cards" fields={r.connection} />
        <DirectionBlock title="Your twin's card vs them" d={r.mineToThem} />
        <DirectionBlock title="Their twin's card vs you" d={r.theirsToMe} />

        {t.gifted_song && (
          <section className="rounded-xl bg-gradient-to-br from-[#9a3412] to-[#ea580c] p-6">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/80">The real test</p>
            <p className="mt-2 text-lg">
              If you're their twin, this song is in your library and you've played it
              {t.gifted_plays ? <> <b>{t.gifted_plays}</b> times</> : " a lot"}:
            </p>
            <p className="mt-3 text-2xl font-black">{t.gifted_song}</p>
            {t.gifted_artist && <p className="text-white/85">{t.gifted_artist}</p>}
          </section>
        )}

        <section className="rounded-xl bg-elevated p-6">
          {both ? (
            <Reveal contact={other?.contact ?? null} theyAdult={!!other?.is_adult} meAdult={user.is_adult} />
          ) : iConfirmed ? (
            <p className="text-lg">
              <span className="font-bold text-accent">You confirmed.</span> Waiting for {candidate.alias} to do the same —
              contact unlocks the moment they do.
            </p>
          ) : (
            <form action={confirmTwin.bind(null, id)} className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-lg font-bold">Is this your twin?</p>
                <p className="text-sm text-muted">
                  {theyConfirmed ? "They already said yes. " : ""}Contacts unlock only when you both confirm.
                </p>
              </div>
              <button className="btn-primary">Yes, that's my twin</button>
            </form>
          )}
        </section>

        <Link href="/matches" className="inline-block text-sm font-bold text-muted hover:text-white">
          ← All matches
        </Link>
      </div>
    </div>
  );
}

function Reveal({ contact, theyAdult, meAdult }: { contact: string | null; theyAdult: boolean; meAdult: boolean }) {
  if (!meAdult || !theyAdult) {
    return (
      <p className="text-lg">
        <span className="font-bold text-accent">It's a match!</span> Contact exchange is 18+ only, so we can't show
        details here.
      </p>
    );
  }
  return (
    <div className="animate-[fadeIn_.5s_ease-out] text-center">
      <p className="text-sm font-bold uppercase tracking-[0.2em] text-accent">Twins confirmed</p>
      <p className="mt-3 text-3xl font-black">{contact ?? "They didn't leave a contact"}</p>
      <p className="mt-2 text-sm text-muted">Say hi. Start with the shared song.</p>
    </div>
  );
}

function DirectionBlock({ title, d }: { title: string; d: Direction }) {
  const location: FieldResult = {
    key: "loc",
    label: "Location",
    weight: 0,
    ok: d.inRadius,
    detail: d.distanceKm != null ? `${Math.round(d.distanceKm)} km away` : undefined,
  };
  return <Block title={title} fields={[location, ...d.fields]} />;
}

function Block({ title, subtitle, fields }: { title: string; subtitle?: string; fields: FieldResult[] }) {
  return (
    <section>
      <h2 className="text-xl font-bold">{title}</h2>
      {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
      {fields.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Nothing to compare — one side left these blank.</p>
      ) : (
        <ul className="mt-3 divide-y divide-white/5 rounded-xl bg-elevated">
          {fields.map((f) => (
            <li key={f.key} className="flex items-center justify-between gap-4 px-4 py-3">
              <span className="flex items-center gap-3">
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-black ${
                    f.ok ? "bg-accent text-black" : "bg-danger/20 text-danger"
                  }`}
                >
                  {f.ok ? "✓" : "✕"}
                </span>
                <span className="font-semibold">{f.label}</span>
              </span>
              {/* values are only revealed when they match, so nobody can fish for answers */}
              <span className="truncate text-sm text-muted">{f.ok ? f.detail : "doesn't match"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
