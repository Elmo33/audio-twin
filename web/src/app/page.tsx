import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { countSearchers } from "@/lib/data";

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-16 px-5 pb-16 pt-6">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#7b2ff7] via-[#c23cc9] to-[#ff6a3d] px-6 py-16 sm:px-12 sm:py-24">
        <div className="pointer-events-none absolute -right-20 -top-20 h-80 w-80 rounded-full bg-accent/40 blur-3xl" />
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-white/80">Wrapped 2026</p>
        <h1 className="mt-3 max-w-2xl text-5xl font-black leading-[0.95] tracking-tight sm:text-7xl">
          Your Audio Twin is out there.
        </h1>
        <p className="mt-6 max-w-lg text-lg text-white/90">
          Wrapped matched you with one listener and told you nothing else. Type in what your card shows. When your twin does
          the same, you find each other.
        </p>
        <div className="mt-10 flex flex-wrap items-center gap-4">
          <Link href="/find" className="btn-primary text-lg">
            Find my twin
          </Link>
          <Suspense fallback={<span className="text-sm text-white/80">&nbsp;</span>}>
            <Counter />
          </Suspense>
        </div>
      </section>

      <section>
        <h2 className="mb-6 text-2xl font-bold">How it works</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            {
              n: "01",
              t: "Copy your card",
              d: "City, age, star sign, and the 'How you're connected' screen. Takes about a minute.",
              c: "from-[#1e3264] to-[#2d46b9]",
            },
            {
              n: "02",
              t: "Tell us about you",
              d: "Only what you're comfortable sharing. We match your twin's card against your answers, and theirs against yours.",
              c: "from-[#0d73ec] to-[#1ed760]",
            },
            {
              n: "03",
              t: "Both say “that's me”",
              d: "Contact details stay hidden until you both confirm. 18+ only for contact exchange.",
              c: "from-[#e13300] to-[#f59b23]",
            },
          ].map((s) => (
            <div key={s.n} className={`rounded-xl bg-gradient-to-br ${s.c} p-6`}>
              <p className="text-4xl font-black text-white/40">{s.n}</p>
              <p className="mt-6 text-xl font-bold">{s.t}</p>
              <p className="mt-2 text-sm text-white/85">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl bg-elevated p-6 sm:p-8">
        <h2 className="text-xl font-bold">Why trolls can't fake it</h2>
        <p className="mt-2 max-w-2xl text-muted">
          The “How you're connected” screen — the shared song, the artist hop, the genre — is the same on both twins' cards.
          You can't guess it without the card, and it's the heaviest signal in our matching.
        </p>
      </section>
    </div>
  );
}

async function Counter() {
  await connection();
  const n = await countSearchers();
  if (n < 5) return null;
  return (
    <span className="text-sm font-semibold text-white/90">
      <span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-accent" />
      {n.toLocaleString()} listeners already searching
    </span>
  );
}
