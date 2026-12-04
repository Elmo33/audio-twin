"use client";

import { trackEvent } from "@/app/actions";
import { t } from "@/lib/copy";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL, X_URL } from "@/lib/site";

const d = t.detail;

/** Shown on a match once both sides confirmed: invites the pair to share their story on Instagram / X. */
export function ShareStory() {
  if (!INSTAGRAM_URL && !X_URL) return null;
  const handle = INSTAGRAM_HANDLE ? `@${INSTAGRAM_HANDLE}` : "";
  const [before, after] = d.storyBody.split("{handle}");
  return (
    <section
      aria-labelledby="share-story"
      className="rounded-xl bg-gradient-to-br from-[#833ab4] via-[#fd1d1d]/80 to-[#fcb045]/80 p-6 text-center sm:p-8"
    >
      <h2 id="share-story" className="text-2xl font-black tracking-tight sm:text-3xl">
        {d.storyTitle} 🎧
      </h2>
      <p className="mx-auto mt-3 max-w-xl text-white/90">
        {before}
        <strong className="font-bold">{handle}</strong>
        {after}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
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
      <p className="mt-4 text-xs text-white/75">{d.storyNote}</p>
    </section>
  );
}
