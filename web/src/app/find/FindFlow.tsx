"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { CityPicker } from "@/components/CityPicker";
import { ChipField, Field, Label, Num, Text } from "@/components/inputs";
import { markNotifyLimited } from "@/components/NotifyBox";
import { ScreenshotFill, useScreenshotFill } from "@/components/ScreenshotFill";
import { fmt, t, type Dict } from "@/lib/copy";
import { DRAFT_VERSION, parseDraft, type Draft } from "@/lib/draft";
import { RETRY_AFTER_SECONDS, jitter, retryAfterSeconds } from "@/lib/retry";
import { CURRENT_POLICY } from "@/lib/policy-version";
import { LISTENING_AGES, LISTEN_TIMES, STAR_SIGNS, emptyProfile, type Profile, type Submission } from "@/lib/types";
import { ME_MIN, TWIN_REQUIRED, ageOk, cleanEmail, meFilledCount, type SubmitError } from "@/lib/validate";

const YEARS = Array.from({ length: new Date().getFullYear() - 2007 }, (_, i) => new Date().getFullYear() - i);

type TwinKey = (typeof TWIN_REQUIRED)[number];

// Unsaved answers survive a reload or a crashed page in this tab. sessionStorage is cleared when the
// tab closes. The contact field and consent are deliberately left out. submitKey is kept so a retry after
// a reload still matches a save whose response was lost.
const DRAFT_KEY = "find-draft";

function readDraft(): Draft | null {
  try {
    return parseDraft(sessionStorage.getItem(DRAFT_KEY));
  } catch {
    return null;
  }
}

function clearDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {}
}

// No fetch timeout by default. Longer than the server's save deadline (SAVE_DEADLINE_MS, 20s), which
// rolls back a save that isn't done in time, so a save the form gave up on rarely lands.
const SUBMIT_TIMEOUT_MS = 30_000;
// Matches the new-card limit's one-minute window (SUBMIT_WINDOW_SEC in submit.ts).
const RATE_LIMIT_COOLDOWN_SECONDS = 60;

// AbortSignal.timeout is missing before Safari 16 (iOS 15 devices), where calling it would throw.
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return ctrl.signal;
}

// Identifies this card's save across retries, so one whose response was lost isn't saved twice.
const newSubmitKey = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, "0")).join("");

type Step = {
  /** set on steps code needs to find, e.g. the music-field check in next() */
  id?: "connection";
  eyebrow: string;
  title: string;
  bg: string;
  missing: () => string[];
  body: ReactNode;
};

function errorText(t: Dict, e: SubmitError) {
  if (e.error === "twin_missing") {
    return fmt(t.find.errors.twin_missing, { list: e.fields.map((f) => t.find.fields[f]).join(", ") });
  }
  return t.find.errors[e.error];
}

export function FindFlow({ initial }: { initial?: Omit<Submission, "consent"> }) {
  const L = t.find.labels;
  const [twin, setTwin] = useState<Profile>(initial?.twin ?? emptyProfile);
  const [me, setMe] = useState<Profile>(initial?.me ?? emptyProfile);
  const [alias, setAlias] = useState(initial?.alias ?? "");
  const [contact, setContact] = useState(initial?.contact ?? "");
  const [isAdult, setIsAdult] = useState(initial?.isAdult ?? false);
  const [consent, setConsent] = useState(false);
  // Match emails: separate from the contact, which only a confirmed twin sees. Open to everyone 18+.
  const [notify, setNotify] = useState(!!initial?.notifyEmail);
  const [notifyEmail, setNotifyEmail] = useState(initial?.notifyEmail ?? "");
  // The privacy policy this card follows: its own when editing, the current one for a new card. Only
  // v2 cards get news emails (lib/policy.ts), and the match-email wording follows the card's policy.
  const cardPolicy = initial?.policy === 2 || !initial ? CURRENT_POLICY : 1;
  const [news, setNews] = useState(initial?.news ?? false);
  // -1 is the intro; editing an existing card skips it
  const [step, setStep] = useState(initial ? 0 : -1);
  const [musicPrompt, setMusicPrompt] = useState(false);
  const [musicAck, setMusicAck] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<SubmitError | "generic" | "unavailable" | null>(null);
  const [pending, startTransition] = useTransition();
  // Seconds until Submit unlocks after an outage error. Retries are manual and spaced out.
  const [cooldown, setCooldown] = useState(0);
  const [restored, setRestored] = useState(false);
  const [submitKey, setSubmitKey] = useState<string | null>(null);
  const screenshots = useScreenshotFill(twin, setTwin);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  // Restored after mount, not in useState, so the server and first client render match.
  useEffect(() => {
    if (initial) return;
    const d = readDraft();
    if (!d) return;
    /* eslint-disable react-hooks/set-state-in-effect -- reading browser storage after hydration */
    setTwin(d.twin);
    setMe(d.me);
    setAlias(d.alias);
    setIsAdult(d.isAdult);
    setStep(d.step);
    setSubmitKey(d.submitKey);
    setRestored(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [initial]);

  useEffect(() => {
    if (initial || step < 0) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ v: DRAFT_VERSION, twin, me, alias, isAdult, step, submitKey } satisfies Draft));
    } catch {}
  }, [initial, twin, me, alias, isAdult, step, submitKey]);

  function startOver() {
    clearDraft();
    setTwin(emptyProfile);
    setMe(emptyProfile);
    setAlias("");
    setContact("");
    setIsAdult(false);
    setConsent(false);
    setCooldown(0);
    setError(null);
    setShowErrors(false);
    setRestored(false);
    setSubmitKey(null);
    setStep(0);
  }

  const tw = <K extends keyof Profile>(k: K) => (v: Profile[K]) => setTwin((p) => ({ ...p, [k]: v }));
  const m = <K extends keyof Profile>(k: K) => (v: Profile[K]) => setMe((p) => ({ ...p, [k]: v }));
  const needTwin = (keys: TwinKey[]) => keys.filter((k) => twin[k] == null).map((k) => t.find.fields[k]);
  const signLabel = (v: (typeof STAR_SIGNS)[number]) => t.options.signs[v];
  const listenLabel = (v: (typeof LISTEN_TIMES)[number]) => t.options.listens[v];

  const screenshotFill = <ScreenshotFill {...screenshots} />;

  const steps: Step[] = [
    {
      eyebrow: t.find.eyebrowTwin,
      title: t.find.titles.profile,
      bg: "from-[#5b21b6] via-[#9333ea] to-[#db2777]",
      missing: () => [
        ...needTwin(["city", "age", "star_sign", "listens", "joined_month", "joined_year"]),
        ...(ageOk(twin.age) ? [] : [L.twinAgeMissing]),
      ],
      body: (
        <>
          {screenshotFill}
          <Field label={L.twinCity} hint={L.twinCityHint} req="required">
            <CityPicker value={twin.city} onChange={tw("city")} placeholder={L.cityPlaceholder} required />
          </Field>
          <Field label={L.age} req="required">
            <Num value={twin.age} onChange={tw("age")} placeholder="e.g. 24" min={10} max={100} required />
            {!ageOk(twin.age) && <p className="mt-1 text-sm text-[#facc15]">{L.twinAgeLow}</p>}
          </Field>
          <ChipField label={L.sign} req="required" options={STAR_SIGNS} value={twin.star_sign} onChange={tw("star_sign")} render={signLabel} />
          <ChipField label={L.listens} req="required" options={LISTEN_TIMES} value={twin.listens} onChange={tw("listens")} render={listenLabel} />
          <JoinedPicker t={t} label={L.joined} p={twin} set={setTwin} monthReq="required" yearReq="required" />
        </>
      ),
    },
    {
      eyebrow: t.find.eyebrowTwin,
      id: "connection",
      title: t.find.titles.connection,
      bg: "from-[#065f46] via-[#059669] to-[#1ed760]",
      missing: () => needTwin(["artist_a", "artist_b"]),
      body: (
        <>
          {screenshotFill}
          <p className="text-sm text-white/85">{L.connectionHint}</p>
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <Field label={L.hopFrom} req="required">
              <Text value={twin.artist_a} onChange={tw("artist_a")} placeholder={L.artist} required />
            </Field>
            <span aria-hidden className="pb-3 text-xl font-black">→</span>
            <Field label={L.hopTo} req="required">
              <Text value={twin.artist_b} onChange={tw("artist_b")} placeholder={L.artist} required />
            </Field>
          </div>
          {/* The music fields: optional (cards differ), but a twin match needs one of them to agree. */}
          <div id="music-fields" className="space-y-4 rounded-xl border border-[#facc15]/50 bg-black/20 p-4">
            <div>
              <p className="font-bold">{t.find.musicTitle}</p>
              <p className="mt-1 text-sm text-white/85">{t.find.musicIntro}</p>
            </div>
            <Field label={L.genre} req="key">
              <Text value={twin.genre} onChange={tw("genre")} placeholder={L.genrePlaceholder} />
            </Field>
            <p className="pt-1 text-sm font-semibold text-white/85">{L.playedLine}</p>
            <Field label={L.song} req="key">
              <Text value={twin.song} onChange={tw("song")} placeholder={L.songTitle} />
            </Field>
            <Field label={L.by} req="optional">
              <Text value={twin.song_artist} onChange={tw("song_artist")} placeholder={L.artist} />
            </Field>
            <Field label={L.moreThan} req="optional">
              <Num value={twin.play_threshold} onChange={tw("play_threshold")} placeholder="e.g. 50" min={1} />
            </Field>
            <Field label={L.sharedArtists} hint={L.sharedArtistsHint} req="key">
              <Num value={twin.shared_artists} onChange={tw("shared_artists")} placeholder="e.g. 13" min={1} max={100} />
            </Field>
            <Field label={L.sharedSongs} hint={L.sharedSongsHint} req="key">
              <Num value={twin.shared_songs} onChange={tw("shared_songs")} placeholder="e.g. 13" min={1} max={100} />
            </Field>
          </div>
          <ChipField
            label={L.listeningAge}
            req="optional"
            options={LISTENING_AGES}
            value={twin.listening_age}
            onChange={tw("listening_age")}
            render={(v) => v}
          />
        </>
      ),
    },
    {
      eyebrow: t.find.eyebrowTwin,
      title: t.find.titles.library,
      bg: "from-[#9a3412] via-[#ea580c] to-[#facc15]",
      missing: () => [],
      body: (
        <>
          {screenshotFill}
          <p className="text-sm text-white/90">{L.giftedIntro}</p>
          <Field label={L.giftedSong} req="optional">
            <Text value={twin.gifted_song} onChange={tw("gifted_song")} placeholder={L.songTitle} />
          </Field>
          <Field label={L.by} req="optional">
            <Text value={twin.gifted_artist} onChange={tw("gifted_artist")} placeholder={L.artist} />
          </Field>
          <Field label={L.giftedPlays} req="optional">
            <Num value={twin.gifted_plays} onChange={tw("gifted_plays")} placeholder="e.g. 137" min={1} />
          </Field>
        </>
      ),
    },
    {
      eyebrow: t.find.eyebrowMe,
      title: t.find.titles.me,
      bg: "from-[#1e3a8a] via-[#2563eb] to-[#06b6d4]",
      missing: () => {
        const short = ME_MIN - meFilledCount(me);
        return [
          ...(me.city ? [] : [t.find.meMissingCity]),
          ...(short > 0 ? [fmt(t.find.meMissingMore, { n: short })] : []),
          ...(ageOk(me.age) ? [] : [L.meAgeMissing]),
        ];
      },
      body: (
        <>
          <p className="text-sm text-white/90">{L.meIntro}</p>
          <Field label={L.meCity} hint={L.meCityHint} req="required">
            <CityPicker value={me.city} onChange={m("city")} placeholder={L.townPlaceholder} required />
          </Field>
          <Field label={L.meAge} hint={L.meAgeHint} req="counts">
            <Num value={me.age} onChange={m("age")} placeholder={L.skip} min={10} max={100} />
            {!ageOk(me.age) && <p className="mt-1 text-sm text-[#facc15]">{L.meAgeLow}</p>}
          </Field>
          <ChipField label={L.meSign} req="counts" options={STAR_SIGNS} value={me.star_sign} onChange={m("star_sign")} render={signLabel} />
          <ChipField label={L.meListens} req="counts" options={LISTEN_TIMES} value={me.listens} onChange={m("listens")} render={listenLabel} />
          <JoinedPicker t={t} label={L.meJoined} hint={L.meJoinedHint} p={me} set={setMe} monthReq="optional" yearReq="counts" withHelp />
        </>
      ),
    },
    {
      eyebrow: t.find.eyebrowMe,
      title: t.find.titles.contact,
      bg: "from-[#111827] via-[#14532d] to-[#1ed760]",
      missing: () => [
        ...(notify && !cleanEmail(notifyEmail) ? [t.notify.emailMissing] : []),
        ...(consent ? [] : [L.consentMissing]),
      ],
      body: (
        <>
          <Field label={L.alias} hint={L.aliasHint} req="optional">
            <input
              className="field"
              value={alias}
              maxLength={32}
              placeholder={L.aliasPlaceholder}
              onChange={(e) => setAlias(e.target.value)}
            />
          </Field>
          <label className="flex cursor-pointer items-start gap-3 rounded-md bg-black/30 p-3">
            <input
              type="checkbox"
              checked={isAdult}
              onChange={(e) => setIsAdult(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-[#1ed760]"
            />
            <span className="text-sm">
              {L.adult}
              <span className="ml-1 text-white/70">({t.find.optional})</span>
            </span>
          </label>
          {isAdult && (
            <Field label={L.contact} hint={L.contactHint} req="optional">
              <input
                className="field"
                value={contact}
                maxLength={120}
                placeholder={L.contactPlaceholder}
                onChange={(e) => setContact(e.target.value)}
              />
            </Field>
          )}
          <label className="flex cursor-pointer items-start gap-3 rounded-md bg-black/30 p-3">
            <input
              type="checkbox"
              checked={notify}
              onChange={(e) => {
                setNotify(e.target.checked);
                // An email left as the contact is the likely address, so it's offered.
                if (e.target.checked && !notifyEmail && cleanEmail(contact)) setNotifyEmail(contact.trim());
              }}
              className="mt-1 h-4 w-4 shrink-0 accent-[#1ed760]"
            />
            <span className="text-sm">
              {cardPolicy === 2 ? t.notify.formLabelV2 : t.notify.formLabel}
              <span className="ml-1 text-white/70">({t.find.optional})</span>
              <span className="mt-1 block text-white/70">{cardPolicy === 2 ? t.notify.formHintV2 : t.notify.formHint}</span>
            </span>
          </label>
          {notify && (
            <Field label={t.notify.email} req="optional">
              <input
                className="field"
                type="email"
                autoComplete="email"
                value={notifyEmail}
                maxLength={254}
                placeholder={t.notify.emailPlaceholder}
                onChange={(e) => setNotifyEmail(e.target.value)}
              />
            </Field>
          )}
          {notify && cardPolicy === 2 && (
            <label className="flex cursor-pointer items-start gap-3 rounded-md bg-black/30 p-3">
              <input
                type="checkbox"
                checked={news}
                onChange={(e) => setNews(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-[#1ed760]"
              />
              <span className="text-sm">
                {t.notify.newsLabel}
                <span className="ml-1 text-white/70">({t.find.optional})</span>
                <span className="mt-1 block text-white/70">{t.notify.newsHint}</span>
              </span>
            </label>
          )}
          <label className="flex cursor-pointer items-start gap-3 rounded-md bg-black/30 p-3">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-[#1ed760]"
            />
            <span className="text-sm">
              {/* Agreeing to the terms only. The Privacy Policy is information, not something to agree to:
                  the data is handled to run the matching asked for (GDPR Art. 6(1)(b)), not on consent. */}
              {L.consentPre}{" "}
              <Link href="/terms" target="_blank" prefetch={false} className="font-bold underline">
                {t.common.terms}
              </Link>
              <span className="ml-1 text-white/70">({t.find.required})</span>
              <span className="mt-1 block text-white/70">
                {L.consentPrivacy}{" "}
                <Link href="/privacy" target="_blank" prefetch={false} className="font-bold underline">
                  {t.common.privacy}
                </Link>
              </span>
            </span>
          </label>
        </>
      ),
    },
  ];

  if (step === -1) {
    return (
      <div className="mx-auto w-full max-w-md px-4 pb-10">
        <section className="animate-[fadeIn_.35s_ease-out] rounded-2xl bg-gradient-to-br from-[#7b2ff7] via-[#c23cc9] to-[#ff6a3d] p-6 shadow-2xl">
          <h1 className="text-3xl font-black leading-tight tracking-tight">{t.find.intro.title}</h1>
          <p className="mt-4 text-white/95">{t.find.intro.body}</p>
          <p className="mt-4 rounded-md bg-black/25 p-3 font-semibold">{t.find.intro.both}</p>
          <p className="mt-4 text-white/95">
            {t.find.intro.close}{" "}
            <Link href="/how-it-works" target="_blank" prefetch={false} className="font-bold underline">
              {t.common.howItWorks}
            </Link>
          </p>
          <p className="mt-4 text-sm text-white/85">{t.find.intro.quick}</p>
          <p className="mt-2 text-sm text-white/85">
            {t.find.intro.data}{" "}
            <Link href="/privacy" target="_blank" prefetch={false} className="font-bold underline">
              {t.common.privacy}
            </Link>
          </p>
        </section>
        <div className="mt-6 flex justify-end">
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setStep(0);
            }}
          >
            {t.find.intro.start}
          </button>
        </div>
      </div>
    );
  }

  // A draft saved by an older version of the form can point past the last step.
  if (step >= steps.length) {
    setStep(steps.length - 1);
    return null;
  }

  const current = steps[step];
  const missing = current.missing();
  const last = step === steps.length - 1;

  function next() {
    if (missing.length) {
      setShowErrors(true);
      return;
    }
    setShowErrors(false);
    // A gentle check, never a block: with no music field, a twin match can only come through the
    // artist hop. Asked once; "My card doesn't show them" carries on.
    if (current.id === "connection" && !musicAck && !twin.genre && !twin.song && twin.shared_artists == null && twin.shared_songs == null) {
      setMusicPrompt(true);
      return;
    }
    setMusicPrompt(false);
    if (!last) {
      setStep(step + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setError(null);
    const key = submitKey ?? newSubmitKey();
    setSubmitKey(key);
    startTransition(async () => {
      try {
        // Unticked and never on: left out, so an email added another way (e.g. the one-off) stays.
        const notifyField = notify ? notifyEmail : initial?.notifyEmail ? null : undefined;
        const body: Submission = {
          twin, me, alias, contact: contact || null, isAdult, consent, submitKey: key, notifyEmail: notifyField,
          // A new card is saved under the policy this page showed; v1 cards keep theirs (the server checks).
          policy: cardPolicy,
          ...(cardPolicy === 2 ? { news: notify && news } : {}),
          campaign: new URLSearchParams(location.search).get("ref"),
        };
        const res = await fetch("/api/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: timeoutSignal(SUBMIT_TIMEOUT_MS),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.ok) {
          clearDraft();
          // Saved, but match emails weren't turned on: the box on /matches says why.
          if (data.notice === "notify_limited") markNotifyLimited();
          // Full load so a tab opened before a deploy picks up the new build.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/matches");
          return;
        }
        if (res.status === 503 || res.status === 502 || res.status === 504) {
          setError("unavailable");
          setCooldown(jitter(retryAfterSeconds(res.headers.get("retry-after"))));
          return;
        }
        setError(res.status === 422 && data?.error ? data : "generic");
        // The server's shortest limit window is a minute, so retrying sooner is refused again.
        if (res.status === 422 && data?.error === "rate_limited") setCooldown(jitter(RATE_LIMIT_COOLDOWN_SECONDS));
      } catch {
        // Offline, timed out, or the connection dropped: the same advice applies.
        setError("unavailable");
        setCooldown(jitter(RETRY_AFTER_SECONDS));
      }
    });
  }

  function back() {
    setShowErrors(false);
    setStep(initial ? Math.max(0, step - 1) : step - 1);
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-10">
      <div className="mb-3">
        <p className="mb-2 text-sm font-bold text-muted">{fmt(t.find.stepOf, { x: step + 1, y: steps.length })}</p>
        <div
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={step + 1}
          aria-label={fmt(t.find.stepOf, { x: step + 1, y: steps.length })}
          className="h-1 overflow-hidden rounded-full bg-white/20"
        >
          <span className="block h-full bg-white transition-all duration-500" style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
        </div>
        <p className="mt-2 text-xs text-muted">{t.find.closeEnough}</p>
        {restored && (
          <p className="mt-2 text-xs text-muted">
            {t.find.draftRestored}{" "}
            <button type="button" onClick={startOver} className="rounded font-bold underline hover:text-white">
              {t.find.startOver}
            </button>
          </p>
        )}
      </div>

      <section
        key={step}
        className={`animate-[fadeIn_.35s_ease-out] rounded-2xl bg-gradient-to-br ${current.bg} p-5 shadow-2xl sm:p-6`}
      >
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/80">{current.eyebrow}</p>
        <h1 ref={headingRef} tabIndex={-1} className="mb-6 mt-2 text-3xl font-black leading-tight tracking-tight outline-none">
          {current.title}
        </h1>
        <div className="space-y-5">{current.body}</div>
      </section>

      {/* On phones the messages and Back/Next stay pinned to the bottom of the screen while the step
          is in view, so nobody has to scroll to the end of a long step to move on or to see what's
          missing. pb adds the iPhone home-bar inset. */}
      <div className="sticky bottom-0 z-10 -mx-4 mt-6 bg-base/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:static sm:mx-0 sm:bg-transparent sm:px-0 sm:pb-0 sm:pt-0 sm:backdrop-blur-none">
        <div role="alert">
          {musicPrompt && current.id === "connection" && (
            <div className="mb-3 rounded-md border border-[#facc15]/50 sm:mb-0 sm:mt-4 bg-[#facc15]/10 px-4 py-3 text-sm">
              <p>{t.find.musicCheck}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary px-4 py-1.5 text-sm"
                  onClick={() => {
                    setMusicPrompt(false);
                    document.getElementById("music-fields")?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                >
                  {t.find.musicAdd}
                </button>
                <button
                  type="button"
                  className="btn-ghost px-4 py-1.5 text-sm"
                  onClick={() => {
                    setMusicAck(true);
                    setMusicPrompt(false);
                    setStep(step + 1);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  {t.find.musicSkip}
                </button>
              </div>
            </div>
          )}
          {showErrors && missing.length > 0 && (
            <p className="mb-3 rounded-md bg-danger/15 px-4 py-3 text-sm text-danger sm:mb-0 sm:mt-4">
              {fmt(t.find.missing, { list: missing.join(", ") })}
            </p>
          )}
          {error && (
            <p className="mb-3 rounded-md bg-danger/15 px-4 py-3 text-sm text-danger sm:mb-0 sm:mt-4">
              {error === "generic" || error === "unavailable" ? t.find.errors[error] : errorText(t, error)}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 sm:mt-6">
          <button type="button" onClick={back} className={`btn-ghost ${initial && step === 0 ? "invisible" : ""}`}>
            {t.find.back}
          </button>
          <button type="button" onClick={next} disabled={pending || (last && cooldown > 0)} className="btn-primary flex-1 sm:flex-none">
            {!last ? t.find.next : pending ? t.find.submitting : cooldown > 0 ? fmt(t.find.retryIn, { s: cooldown }) : t.find.submit}
          </button>
        </div>
      </div>
    </div>
  );
}

function JoinedPicker({
  t,
  label,
  hint,
  p,
  set,
  monthReq,
  yearReq,
  withHelp,
}: {
  t: Dict;
  label: string;
  hint?: string;
  p: Profile;
  set: (fn: (p: Profile) => Profile) => void;
  monthReq: "required" | "optional";
  yearReq: "required" | "counts";
  withHelp?: boolean;
}) {
  const yearHintId = useId();
  const helpId = useId();
  const [helpOpen, setHelpOpen] = useState(false);
  const L = t.find.labels;

  return (
    <fieldset>
      <legend className="flex w-full items-start justify-between gap-2">
        <Label>{label}</Label>
        {withHelp && (
          <button
            type="button"
            aria-expanded={helpOpen}
            aria-controls={helpId}
            onClick={() => setHelpOpen((o) => !o)}
            className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/25"
          >
            {L.meJoinedHelp}
          </button>
        )}
      </legend>
      {hint && <p id={yearHintId} className="mb-2 text-xs text-white/70">{hint}</p>}
      {withHelp && helpOpen && (
        <div id={helpId} className="mb-3 rounded-xl bg-black/35 p-4 text-sm text-white/85">
          <p className="mb-2 font-bold text-white">{L.meJoinedHelpTitle}</p>
          <ul className="space-y-1.5">
            <li>
              <span aria-hidden="true">📧 </span>
              <b className="text-white">{L.meJoinedHelpEmail}</b> {L.meJoinedHelpEmailBody}
            </li>
            <li>
              <span aria-hidden="true">🎵 </span>
              <b className="text-white">{L.meJoinedHelpPlaylists}</b> {L.meJoinedHelpPlaylistsBody}
            </li>
          </ul>
          <p className="mt-3 border-t border-white/15 pt-2 text-xs text-white/70">{L.meJoinedHelpGuess}</p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
        <label className="block">
          <Label req={monthReq}>{t.find.labels.month}</Label>
          <select
            className="field"
            value={p.joined_month ?? ""}
            aria-required={monthReq === "required" || undefined}
            onChange={(e) => set((x) => ({ ...x, joined_month: e.target.value ? Number(e.target.value) : null }))}
          >
            <option value="">—</option>
            {t.options.months.map((mo, i) => (
              <option key={i} value={i + 1}>{mo}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <Label req={yearReq}>{t.find.labels.year}</Label>
          <select
            className="field"
            value={p.joined_year ?? ""}
            aria-required={yearReq === "required" || undefined}
            aria-describedby={hint ? yearHintId : undefined}
            onChange={(e) => set((x) => ({ ...x, joined_year: e.target.value ? Number(e.target.value) : null }))}
          >
            <option value="">—</option>
            {YEARS.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </label>
      </div>
    </fieldset>
  );
}
