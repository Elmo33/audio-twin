import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { deleteMe } from "../actions";
import { Avatar } from "@/components/Avatar";
import { CopyButton } from "@/components/CopyButton";
import { currentUser, findCandidates, getProfiles, type Candidate } from "@/lib/data";

export const metadata: Metadata = { title: "My twin matches" };

export default function MatchesPage() {
  return (
    <Suspense fallback={<HeaderSkeleton />}>
      <Matches />
    </Suspense>
  );
}

async function Matches() {
  const user = await currentUser();
  if (!user) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-6 px-5 py-24 text-center">
        <h1 className="text-3xl font-black">No search yet</h1>
        <p className="text-muted">
          Copy your Audio Twin card first. Already did it on another device? Use your private link.
        </p>
        <Link href="/find" className="btn-primary">Find my twin</Link>
      </div>
    );
  }

  const [candidates, mine] = await Promise.all([findCandidates(user), getProfiles(user.id)]);
  const mutual = candidates.filter((c) => c.result.mutual);
  const possible = candidates.filter((c) => !c.result.mutual);
  const city = mine?.twin.city?.name ?? "your area";

  return (
    <div className="flex flex-col">
      <header className="bg-gradient-to-b from-[#3b1d6e] to-base px-5 pb-8 pt-12 sm:px-10">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 sm:flex-row sm:items-end">
          <div className="flex h-44 w-44 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#7b2ff7] to-[#1ed760] shadow-2xl">
            <span className="text-7xl font-black">{candidates.length}</span>
          </div>
          <div>
            <p className="text-sm font-bold">Playlist</p>
            <h1 className="my-2 text-5xl font-black tracking-tight sm:text-7xl">Twin Matches</h1>
            <p className="text-sm text-muted">
              <span className="font-bold text-white">{user.alias}</span> · {mutual.length} mutual · {possible.length}{" "}
              possible · near {city}
            </p>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-5xl px-5 sm:px-10">
        <div className="flex flex-wrap items-center gap-3 py-6">
          <CopyButton
            path="/"
            label="Share — more listeners, more matches"
            className="btn-primary"
            share={{ title: "Audio Twin Finder", text: `I'm looking for my Spotify Audio Twin near ${city} 👯` }}
          />
          <CopyButton path={`/r/${user.token}`} label="Copy my private link" />
        </div>

        {candidates.length === 0 ? (
          <div className="rounded-xl bg-elevated p-8 text-center">
            <p className="text-xl font-bold">Your twin hasn't shown up yet.</p>
            <p className="mx-auto mt-2 max-w-md text-muted">
              That just means they haven't found this site. Share it with your Wrapped story. Save your private link to
              check back later.
            </p>
          </div>
        ) : (
          <>
            {mutual.length > 0 && <Section title="Mutual matches" items={mutual} offset={0} />}
            {possible.length > 0 && <Section title="Possible twins" items={possible} offset={mutual.length} />}
          </>
        )}

        <div className="mt-12 flex flex-wrap gap-6 border-t border-white/10 pt-6 text-sm text-muted">
          <Link href="/find" className="hover:text-white">Edit my answers</Link>
          <form action={deleteMe}>
            <button className="hover:text-danger">Delete my data</button>
          </form>
        </div>
      </div>
    </div>
  );
}

function Section({ title, items, offset }: { title: string; items: Candidate[]; offset: number }) {
  return (
    <section className="mb-8">
      <h2 className="mb-2 text-2xl font-bold">{title}</h2>
      <div className="grid grid-cols-[2rem_1fr_auto] gap-x-4 border-b border-white/10 px-3 pb-2 text-xs uppercase tracking-wider text-muted sm:grid-cols-[2rem_1fr_1fr_auto]">
        <span>#</span>
        <span>Listener</span>
        <span className="hidden sm:block">Matching</span>
        <span>Score</span>
      </div>
      <ol className="mt-2">
        {items.map((c, i) => {
          const hits = [...c.result.connection, ...c.result.mineToThem.fields, ...c.result.theirsToMe.fields]
            .filter((f) => f.ok)
            .map((f) => f.label);
          const tags = [...new Set(hits)].slice(0, 4);
          const km = c.result.mineToThem.distanceKm ?? c.result.theirsToMe.distanceKm;
          return (
            <li key={c.id}>
              <Link
                href={`/matches/${c.id}`}
                className="group grid grid-cols-[2rem_1fr_auto] items-center gap-x-4 rounded-md px-3 py-2 hover:bg-white/10 sm:grid-cols-[2rem_1fr_1fr_auto]"
              >
                <span className="text-muted group-hover:hidden">{offset + i + 1}</span>
                <span className="hidden text-accent group-hover:inline">▶</span>
                <span className="flex min-w-0 items-center gap-3">
                  <Avatar name={c.alias} size={44} />
                  <span className="min-w-0">
                    <span className={`block truncate font-semibold ${c.result.mutual ? "text-accent" : ""}`}>
                      {c.alias}
                    </span>
                    <span className="block truncate text-sm text-muted">
                      {c.me.city?.name}
                      {km != null && ` · ${Math.round(km)} km`}
                    </span>
                  </span>
                </span>
                <span className="hidden flex-wrap gap-1 sm:flex">
                  {tags.map((t) => (
                    <span key={t} className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{t}</span>
                  ))}
                </span>
                <span className="text-right">
                  <span className="block font-bold">{Math.round(c.result.ratio * 100)}%</span>
                  <span className="block text-xs text-muted">
                    {c.result.matched}/{c.result.compared} fields
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function HeaderSkeleton() {
  return (
    <div className="bg-gradient-to-b from-[#3b1d6e] to-base px-5 pb-8 pt-12 sm:px-10">
      <div className="mx-auto flex max-w-5xl items-end gap-6">
        <div className="h-44 w-44 animate-pulse rounded-md bg-white/10" />
        <div className="h-16 w-72 animate-pulse rounded bg-white/10" />
      </div>
    </div>
  );
}
