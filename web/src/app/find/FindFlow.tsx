"use client";

import { useState, useTransition, type ReactNode } from "react";
import { submitProfiles } from "../actions";
import { CityPicker } from "@/components/CityPicker";
import { Chips, Field, Label, Num, Text } from "@/components/inputs";
import { LISTEN_TIMES, MONTHS, STAR_SIGNS, emptyProfile, type Profile, type Submission } from "@/lib/types";

const YEARS = Array.from({ length: new Date().getFullYear() - 2007 }, (_, i) => new Date().getFullYear() - i);

type Step = {
  eyebrow: string;
  title: string;
  bg: string;
  missing: () => string[];
  body: ReactNode;
};

export function FindFlow({ initial }: { initial?: Submission }) {
  const [twin, setTwin] = useState<Profile>(initial?.twin ?? emptyProfile);
  const [me, setMe] = useState<Profile>(initial?.me ?? emptyProfile);
  const [alias, setAlias] = useState(initial?.alias ?? "");
  const [contact, setContact] = useState(initial?.contact ?? "");
  const [isAdult, setIsAdult] = useState(initial?.isAdult ?? false);
  const [step, setStep] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const t = <K extends keyof Profile>(k: K) => (v: Profile[K]) => setTwin((p) => ({ ...p, [k]: v }));
  const m = <K extends keyof Profile>(k: K) => (v: Profile[K]) => setMe((p) => ({ ...p, [k]: v }));
  const need = (p: Profile, keys: [keyof Profile, string][]) => keys.filter(([k]) => p[k] == null).map(([, l]) => l);

  const steps: Step[] = [
    {
      eyebrow: "Your twin's card · 1/3",
      title: "Your audio twin is close to…",
      bg: "from-[#5b21b6] via-[#9333ea] to-[#db2777]",
      missing: () =>
        need(twin, [
          ["city", "city"], ["age", "age"], ["star_sign", "star sign"],
          ["listens", "listening time"], ["joined_month", "joined month"], ["joined_year", "joined year"],
        ]),
      body: (
        <>
          <Field label="City on the card" hint="as shown, e.g. Vienna">
            <CityPicker value={twin.city} onChange={t("city")} placeholder="Search city…" />
          </Field>
          <Field label="Age">
            <Num value={twin.age} onChange={t("age")} placeholder="24" min={10} max={100} />
          </Field>
          <div>
            <Label>Star sign</Label>
            <Chips options={STAR_SIGNS} value={twin.star_sign} onChange={t("star_sign")} />
          </div>
          <div>
            <Label>Usually listens</Label>
            <Chips options={LISTEN_TIMES} value={twin.listens} onChange={t("listens")} />
          </div>
          <JoinedPicker p={twin} set={setTwin} />
        </>
      ),
    },
    {
      eyebrow: "Your twin's card · 2/3",
      title: "How you're connected",
      bg: "from-[#065f46] via-[#059669] to-[#1ed760]",
      missing: () =>
        need(twin, [
          ["artist_a", "first artist"], ["artist_b", "second artist"], ["genre", "genre"],
          ["song", "song"], ["song_artist", "song artist"], ["play_threshold", "play count"],
        ]),
      body: (
        <>
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <Field label="Hop from">
              <Text value={twin.artist_a} onChange={t("artist_a")} placeholder="Artist" />
            </Field>
            <span className="pb-3 text-xl font-black">→</span>
            <Field label="to">
              <Text value={twin.artist_b} onChange={t("artist_b")} placeholder="Artist" />
            </Field>
          </div>
          <Field label="Shared top genre">
            <Text value={twin.genre} onChange={t("genre")} placeholder="e.g. Indie pop" />
          </Field>
          <p className="pt-2 text-sm font-semibold text-white/80">“You each played … more than N times”</p>
          <Field label="Song">
            <Text value={twin.song} onChange={t("song")} placeholder="Song title" />
          </Field>
          <Field label="By">
            <Text value={twin.song_artist} onChange={t("song_artist")} placeholder="Artist" />
          </Field>
          <Field label="More than … times">
            <Num value={twin.play_threshold} onChange={t("play_threshold")} placeholder="50" min={1} />
          </Field>
        </>
      ),
    },
    {
      eyebrow: "Your twin's card · 3/3",
      title: "From your twin's library",
      bg: "from-[#9a3412] via-[#ea580c] to-[#facc15]",
      missing: () => [],
      body: (
        <>
          <p className="text-sm text-white/85">
            Optional, but powerful: your twin will see this song and know it's theirs.
          </p>
          <Field label="Gifted song">
            <Text value={twin.gifted_song} onChange={t("gifted_song")} placeholder="Song title" />
          </Field>
          <Field label="By">
            <Text value={twin.gifted_artist} onChange={t("gifted_artist")} placeholder="Artist" />
          </Field>
          <Field label="Twin's play count">
            <Num value={twin.gifted_plays} onChange={t("gifted_plays")} placeholder="137" min={1} />
          </Field>
        </>
      ),
    },
    {
      eyebrow: "About you",
      title: "Now, the real you",
      bg: "from-[#1e3a8a] via-[#2563eb] to-[#06b6d4]",
      missing: () => {
        const filled = [me.age, me.star_sign, me.listens, me.joined_year].filter((v) => v != null).length;
        return [...(me.city ? [] : ["your city"]), ...(filled < 2 ? [`${2 - filled} more field(s)`] : [])];
      },
      body: (
        <>
          <p className="text-sm text-white/85">
            City + at least 2 more. Skip anything you don't know — blanks never count against you.
          </p>
          <Field label="Where you actually live" hint="small towns are fine">
            <CityPicker value={me.city} onChange={m("city")} placeholder="Search your town…" />
          </Field>
          <Field label="Your age">
            <Num value={me.age} onChange={m("age")} placeholder="Skip" min={10} max={100} />
          </Field>
          <div>
            <Label>Your star sign</Label>
            <Chips options={STAR_SIGNS} value={me.star_sign} onChange={m("star_sign")} />
          </div>
          <div>
            <Label>When you usually listen</Label>
            <Chips options={LISTEN_TIMES} value={me.listens} onChange={m("listens")} />
          </div>
          <JoinedPicker p={me} set={setMe} hint="Spotify → Account overview" />
        </>
      ),
    },
    {
      eyebrow: "Last step",
      title: "How should your twin find you?",
      bg: "from-[#111827] via-[#14532d] to-[#1ed760]",
      missing: () => [],
      body: (
        <>
          <Field label="Display name" hint="shown to possible twins">
            <input
              className="field"
              value={alias}
              maxLength={32}
              placeholder="e.g. Velvet Otter (random if empty)"
              onChange={(e) => setAlias(e.target.value)}
            />
          </Field>
          <label className="flex cursor-pointer items-start gap-3 rounded-md bg-black/30 p-3">
            <input
              type="checkbox"
              checked={isAdult}
              onChange={(e) => setIsAdult(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[#1ed760]"
            />
            <span className="text-sm">I'm 18 or older and want to exchange contacts with my twin.</span>
          </label>
          {isAdult && (
            <Field label="Instagram or email" hint="hidden until you both confirm">
              <input
                className="field"
                value={contact}
                maxLength={120}
                placeholder="@handle or you@mail.com"
                onChange={(e) => setContact(e.target.value)}
              />
            </Field>
          )}
        </>
      ),
    },
  ];

  const current = steps[step];
  const missing = current.missing();
  const last = step === steps.length - 1;

  function next() {
    if (missing.length) {
      setShowErrors(true);
      return;
    }
    setShowErrors(false);
    if (!last) {
      setStep(step + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await submitProfiles({ twin, me, alias, contact: contact || null, isAdult });
      if (res?.error) setError(res.error);
    });
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-10">
      <div className="mb-3 flex gap-1">
        {steps.map((_, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Step ${i + 1}`}
            onClick={() => i < step && setStep(i)}
            className="h-1 flex-1 overflow-hidden rounded-full bg-white/20"
          >
            <span
              className="block h-full bg-white transition-all duration-500"
              style={{ width: i <= step ? "100%" : "0%" }}
            />
          </button>
        ))}
      </div>

      <section
        key={step}
        className={`animate-[fadeIn_.35s_ease-out] rounded-2xl bg-gradient-to-br ${current.bg} p-6 shadow-2xl`}
      >
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/75">{current.eyebrow}</p>
        <h1 className="mb-6 mt-2 text-3xl font-black leading-tight tracking-tight">{current.title}</h1>
        <div className="space-y-5">{current.body}</div>
      </section>

      {showErrors && missing.length > 0 && (
        <p className="mt-4 rounded-md bg-danger/15 px-4 py-3 text-sm text-danger">Missing: {missing.join(", ")}</p>
      )}
      {error && <p className="mt-4 rounded-md bg-danger/15 px-4 py-3 text-sm text-danger">{error}</p>}

      <div className="mt-6 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setStep(Math.max(0, step - 1))}
          className={`btn-ghost ${step === 0 ? "invisible" : ""}`}
        >
          Back
        </button>
        <button type="button" onClick={next} disabled={pending} className="btn-primary">
          {last ? (pending ? "Searching…" : "Find my twin") : "Next"}
        </button>
      </div>
    </div>
  );
}

function JoinedPicker({
  p,
  set,
  hint,
}: {
  p: Profile;
  set: (fn: (p: Profile) => Profile) => void;
  hint?: string;
}) {
  return (
    <div>
      <Label hint={hint}>Joined Spotify</Label>
      <div className="grid grid-cols-2 gap-2">
        <select
          className="field"
          value={p.joined_month ?? ""}
          onChange={(e) => set((x) => ({ ...x, joined_month: e.target.value ? Number(e.target.value) : null }))}
        >
          <option value="">Month</option>
          {MONTHS.map((mo, i) => (
            <option key={mo} value={i + 1}>{mo}</option>
          ))}
        </select>
        <select
          className="field"
          value={p.joined_year ?? ""}
          onChange={(e) => set((x) => ({ ...x, joined_year: e.target.value ? Number(e.target.value) : null }))}
        >
          <option value="">Year</option>
          {YEARS.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>
    </div>
  );
}
