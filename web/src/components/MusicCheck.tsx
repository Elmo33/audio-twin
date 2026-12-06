"use client";

import { useActionState, useState } from "react";
import { submitMusicCheck, type MusicCheckState } from "@/app/actions";
import { fmt, t } from "@/lib/copy";
import type { MusicCheck as Check } from "@/lib/music-check";

const m = t.detail.musicCheck;

/**
 * The music check (lib/music-check.ts): pick, blind, the two artists and the gifted song on the other
 * person's card. Shown after "Yes, that's my twin" when their card describes you and both cards are
 * v2. One try, graded on the server; the page then shows the result instead of this form.
 */
export function MusicCheck({ otherId, check }: { otherId: string; check: Check }) {
  const [state, action, pending] = useActionState<MusicCheckState, FormData>(submitMusicCheck.bind(null, otherId), null);
  const [artists, setArtists] = useState<string[]>([]);
  const [song, setSong] = useState<string | null>(null);
  const ready = artists.length === 2 && (!check.songs || song !== null);
  const toggle = (a: string) =>
    setArtists((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : cur.length < 2 ? [...cur, a] : cur));
  const chip = (on: boolean) =>
    `min-h-11 rounded-full border px-4 py-2 text-left text-sm font-bold transition-colors ${
      on ? "border-accent bg-accent text-black" : "border-white/30 hover:border-white"
    }`;

  return (
    <section className="rounded-xl border border-accent/60 bg-elevated p-6">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">{m.eyebrow}</p>
      <p className="mt-2 text-lg font-bold">{m.title}</p>
      <p className="mt-1 text-sm text-muted">{m.body}</p>
      <form action={action} className="mt-5 space-y-5">
        <fieldset>
          <legend className="font-bold">{m.artistsQ}</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {check.artists.map((a) => (
              <button key={a} type="button" aria-pressed={artists.includes(a)} onClick={() => toggle(a)} className={chip(artists.includes(a))}>
                {a}
              </button>
            ))}
          </div>
          {artists.map((a) => (
            <input key={a} type="hidden" name="artist" value={a} />
          ))}
        </fieldset>
        {check.songs && (
          <fieldset>
            <legend className="font-bold">{m.songQ}</legend>
            <div className="mt-3 flex flex-col gap-2">
              {check.songs.map((s) => (
                <button
                  key={s.title}
                  type="button"
                  aria-pressed={song === s.title}
                  onClick={() => setSong(s.title)}
                  className={`${chip(song === s.title)} rounded-xl`}
                >
                  {s.title}
                  {s.artist && <span className={`block text-xs font-normal ${song === s.title ? "text-black/70" : "text-muted"}`}>{s.artist}</span>}
                </button>
              ))}
            </div>
            {song !== null && <input type="hidden" name="song" value={song} />}
          </fieldset>
        )}
        <button className="btn-primary w-full sm:w-auto" disabled={!ready || pending}>
          {pending ? m.pending : m.submit}
        </button>
        {state?.error && (
          <p role="alert" className="text-sm font-bold text-danger">
            {state.error === "pick" ? fmt(m.pick, { song: check.songs ? m.pickSong : "" }) : m.closed}
          </p>
        )}
      </form>
    </section>
  );
}
