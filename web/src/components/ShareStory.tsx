"use client";

import { useActionState } from "react";
import { shareStory, trackEvent, type StoryState } from "@/app/actions";
import { fmt, t } from "@/lib/copy";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL, X_URL } from "@/lib/site";

const d = t.detail;

/**
 * Shown on a match once both sides confirmed, or on a v2 card as soon as you said "that's my twin"
 * (storyOpen in lib/policy.ts): invites people to share their story. Most twins are one-way, so one
 * person's side is a story too, without waiting for the other's yes. Adults can leave
 * an email for it right here ("we're up for sharing our story"); everyone can still tag or DM us.
 * Perfect (two-way) twins get their own wording: they're the rarest stories.
 */
export function ShareStory({
  otherId,
  perfect,
  waitingFor,
  adult,
  saved,
}: {
  otherId: string;
  perfect: boolean;
  /** their name while only you have said yes; null once both have */
  waitingFor: string | null;
  /** only adults are asked for an email: a story may be posted publicly */
  adult: boolean;
  /** the email they already left for this match, if any */
  saved: string | null;
}) {
  const [state, action, pending] = useActionState<StoryState, FormData>(shareStory.bind(null, otherId), null);
  const handle = INSTAGRAM_HANDLE ? `@${INSTAGRAM_HANDLE}` : "";
  const done = state?.saved ?? saved;
  const error = state?.error === "invalid" ? d.storyOptinInvalid : state?.error === "failed" ? d.storyOptinFailed : null;
  const social = INSTAGRAM_URL || X_URL;
  const [before, after] = (waitingFor ? fmt(d.storyBodyWaiting, { name: waitingFor, handle: "{handle}" }) : d.storyBody).split("{handle}");

  if (!adult && !social) return null;
  return (
    <section
      aria-labelledby="share-story"
      className="rounded-xl bg-gradient-to-br from-[#833ab4] via-[#fd1d1d]/80 to-[#fcb045]/80 p-6 text-center sm:p-8"
    >
      <h2 id="share-story" className="text-2xl font-black tracking-tight sm:text-3xl">
        {perfect ? d.storyTitlePerfect : waitingFor ? `${d.storyTitleWaiting} 🎧` : `${d.storyTitle} 🎧`}
      </h2>
      <p className="mx-auto mt-3 max-w-xl text-white/90">
        {perfect ? (
          d.storyBodyPerfect
        ) : (
          <>
            {before}
            <strong className="font-bold">{handle}</strong>
            {after}
          </>
        )}
      </p>

      {adult &&
        (done ? (
          <p role="status" className="mx-auto mt-5 max-w-md rounded-lg bg-black/25 p-4 font-semibold">
            {fmt(d.storyOptinSaved, { email: done })}
          </p>
        ) : (
          <form action={action} className="mx-auto mt-5 max-w-md rounded-lg bg-black/25 p-4 text-left">
            <label htmlFor="story-email" className="font-bold">
              {d.storyOptinLabel}
            </label>
            <p className="mt-1 text-sm text-white/80">{d.storyOptinHint}</p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                id="story-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                placeholder={d.storyOptinPlaceholder}
                className="field min-w-0 flex-1"
              />
              <button className="btn rounded-full bg-white px-6 text-black hover:bg-white/85" disabled={pending}>
                {pending ? d.storyOptinSaving : d.storyOptinBtn}
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-2 text-sm font-semibold">
                {error}
              </p>
            )}
          </form>
        ))}

      {social && (
        <>
          {adult && <p className="mt-5 text-sm text-white/85">{fmt(d.storyOrDm, { handle })}</p>}
          <div className="mt-3 flex flex-wrap justify-center gap-3">
            {INSTAGRAM_URL && (
              <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void trackEvent("story_instagram_click")}
                className="btn rounded-full bg-white px-7 text-black hover:bg-white/85"
              >
                {d.storyInstagram}
              </a>
            )}
            {X_URL && (
              <a
                href={X_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void trackEvent("story_x_click")}
                className="btn rounded-full border border-white/60 px-7 text-white hover:bg-white/10"
              >
                {d.storyX}
              </a>
            )}
          </div>
        </>
      )}
      <p className="mt-4 text-xs text-white/75">{waitingFor ? fmt(d.storyNoteWaiting, { name: waitingFor }) : d.storyNote}</p>
    </section>
  );
}
