"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { trackEvent } from "@/app/actions";
import { t } from "@/lib/copy";
import { buildSharePayload, type TwinCardSummary } from "@/lib/share";
import { renderStory } from "@/lib/story";

const noop = () => () => {};
const FILE_NAME = "audio-twin-story.png";

/**
 * Takes only the twin-card summary from pickTwinCard (on by default, the user can switch it off). It never
 * receives the recovery link, user id, contact details or connection clues, so none of those can end up in a share.
 */
export function ShareSearch({
  twinCard,
  variant = "primary",
  label,
}: {
  twinCard: TwinCardSummary | null;
  variant?: "primary" | "ghost";
  /** Button text, when the default "Share my twin search" doesn't fit (the home page has no search yet) */
  label?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [includeCard, setIncludeCard] = useState(true);
  const [image, setImage] = useState<{ key: string; blob: Blob; url: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const canNativeShare = useSyncExternalStore(noop, () => typeof navigator.share === "function", () => false);
  const ids = { title: useId(), city: useId(), link: useId(), status: useId() };

  const payload = buildSharePayload(t, includeCard ? twinCard : null);
  const imageKey = JSON.stringify(payload.story);
  const imageReady = image?.key === imageKey ? image : null;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    renderStory(payload.story).then((blob) => {
      if (cancelled) return;
      setImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { key: imageKey, blob, url: URL.createObjectURL(blob) };
      });
    });
    return () => {
      cancelled = true;
    };
    // payload.story is derived from imageKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, imageKey]);

  function show() {
    setStatus(null);
    setOpen(true);
    dialogRef.current?.showModal();
  }

  async function nativeShare() {
    const file = imageReady ? new File([imageReady.blob], FILE_NAME, { type: "image/png" }) : null;
    const withFile = file && navigator.canShare?.({ files: [file] }) ? { files: [file], text: `${payload.text} ${payload.url}` } : null;
    try {
      await navigator.share(withFile ?? { text: payload.text, url: payload.url });
      setStatus(t.share.handedOff);
      void trackEvent("share_native");
    } catch (e) {
      setStatus(e instanceof DOMException && e.name === "AbortError" ? t.share.cancelled : t.share.shareFailed);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(payload.url);
      setStatus(t.share.linkCopied);
      void trackEvent("share_copy");
    } catch {
      (document.getElementById(ids.link) as HTMLInputElement | null)?.select();
      setStatus(t.share.copyFailed);
    }
  }

  function download() {
    if (!imageReady) return;
    const a = document.createElement("a");
    a.href = imageReady.url;
    a.download = FILE_NAME;
    a.click();
    setStatus(t.share.downloaded);
    void trackEvent("share_download");
  }

  return (
    <>
      <button type="button" onClick={show} className={variant === "primary" ? "btn-primary text-lg" : "btn-ghost"}>
        {label ?? t.share.cta}
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={ids.title}
        onClose={() => setOpen(false)}
        className="m-auto max-h-[92dvh] w-[min(100vw-1rem,28rem)] overflow-y-auto rounded-2xl bg-elevated p-0 text-white shadow-2xl backdrop:bg-black/70"
      >
        <div className="space-y-4 p-4 sm:p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 id={ids.title} className="text-xl font-bold">
              {t.share.title}
            </h2>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-full px-3 py-1 text-sm font-bold text-muted hover:text-white"
            >
              {t.share.close}
            </button>
          </div>

          <div className="mx-auto aspect-[9/16] w-40 overflow-hidden rounded-lg bg-highlight sm:w-48">
            {imageReady ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageReady.url} alt={t.share.imageAlt} className="h-full w-full object-cover" />
            ) : (
              <p className="flex h-full items-center justify-center p-4 text-center text-xs text-muted">{t.share.rendering}</p>
            )}
          </div>

          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">{t.share.textLabel}</p>
            <p className="rounded-md bg-black/30 p-3 text-sm">{payload.text}</p>
          </div>

          <div className="space-y-1">
            <label htmlFor={ids.link} className="text-xs font-bold uppercase tracking-wider text-muted">
              {t.share.linkLabel}
            </label>
            <input id={ids.link} readOnly value={payload.url} className="field py-2 text-sm" onFocus={(e) => e.target.select()} />
          </div>

          {twinCard && (
            <label htmlFor={ids.city} className="flex cursor-pointer items-start gap-3 rounded-md bg-black/30 p-3">
              <input
                id={ids.city}
                type="checkbox"
                checked={includeCard}
                onChange={(e) => setIncludeCard(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-[#1ed760]"
              />
              <span className="text-sm">
                <span className="block font-semibold">{t.share.includeCard}</span>
                <span className="block text-muted">{t.share.includeCardHint}</span>
              </span>
            </label>
          )}

          <div className="flex flex-col gap-2">
            {canNativeShare && (
              <button type="button" onClick={nativeShare} className="btn-primary">
                {t.share.nativeShare}
              </button>
            )}
            <button type="button" onClick={copyLink} className={canNativeShare ? "btn-ghost" : "btn-primary"}>
              {t.share.copyLink}
            </button>
            <button type="button" onClick={download} disabled={!imageReady} className="btn-ghost">
              {t.share.download}
            </button>
          </div>

          <p id={ids.status} role="status" aria-live="polite" className="min-h-5 text-sm text-accent">
            {status}
          </p>
          <p className="text-xs text-muted">{t.share.stickerHint}</p>
          <p className="text-xs text-muted">{t.share.safeNote}</p>
        </div>
      </dialog>
    </>
  );
}
