"use client";

import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { cityQuery, searchCities } from "@/lib/cities";
import { fmt, t } from "@/lib/copy";
import { CITY_SEARCH_TIMEOUT_MS } from "@/lib/retry";
import { keepEdits, ocrLines, parseCardText, pickCity, type CardRead } from "@/lib/cardText";
import type { City, Profile } from "@/lib/types";

const MAX_FILES = 5;

type Status =
  | { kind: "reading"; done: number; total: number }
  | { kind: "done"; filled: number; unread: number; skipped: number; cityMissed: boolean }
  | { kind: "failed" };

// The engine and English model are ~4 MB, so allow a slow phone connection plenty of time.
const OCR_LOAD_TIMEOUT_MS = 60_000;

async function lookupCity(card: NonNullable<CardRead["city"]>): Promise<City | null> {
  // Aborted on a deadline like CityPicker's, so a stalled shard fills the other fields and isn't
  // left cached for the picker to wait on.
  return pickCity(card, await searchCities(cityQuery(card.name), AbortSignal.timeout(CITY_SEARCH_TIMEOUT_MS)));
}

/**
 * Tesseract.js swallows a failed model download inside createWorker and never settles its promise,
 * reporting the error only through errorHandler, so both that and a deadline end the wait here.
 */
async function startWorker() {
  const { createWorker } = await import("tesseract.js");
  let fail!: (err: unknown) => void;
  const failed = new Promise<never>((_, reject) => (fail = reject));
  const timer = setTimeout(() => fail(new Error("OCR engine load timed out")), OCR_LOAD_TIMEOUT_MS);
  const created = createWorker("eng", undefined, { errorHandler: (err) => fail(err) });
  try {
    return await Promise.race([created, failed]);
  } catch (err) {
    void created.then((w) => w.terminate()).catch(() => {});
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Tesseract misreads small or heavily compressed text (a 720px JPEG read "28" as "p:]").
// Upscaling narrow screenshots to a phone-sized width fixes that.
const OCR_WIDTH = 1080;

async function forOcr(file: File): Promise<File | HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  try {
    if (bitmap.width >= OCR_WIDTH) return file;
    const scale = Math.min(3, OCR_WIDTH / bitmap.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

/**
 * Reads the twin's card from one or more Wrapped screenshots (profile, "How you're connected",
 * "From your twin's library") with Tesseract running in the browser, so images never leave the
 * device. The OCR engine loads only after screenshots are picked.
 *
 * Lives in the form rather than in a step, so a read carries on and stays visible after Next, and
 * only fills fields the user hasn't changed since it started.
 */
export function useScreenshotFill(twin: Profile, setTwin: Dispatch<SetStateAction<Profile>>) {
  const [status, setStatus] = useState<Status | null>(null);
  const latest = useRef(twin);
  useEffect(() => {
    latest.current = twin;
  }, [twin]);

  async function read(picked: File[]) {
    const files = picked.slice(0, MAX_FILES);
    const skipped = picked.length - files.length;
    const before = twin;
    setStatus({ kind: "reading", done: 0, total: files.length });
    try {
      const worker = await startWorker();
      const fields: Partial<Profile> = {};
      let unread = 0;
      let cityCard: CardRead["city"] = null;
      try {
        for (const [i, file] of files.entries()) {
          // One bad file (a HEIC desktop Chrome can't decode, a corrupt image) doesn't lose the others.
          try {
            const { data } = await worker.recognize(await forOcr(file), {}, { blocks: true });
            const card = parseCardText(data.text, ocrLines(data.blocks));
            if (!card.screen || Object.keys(card.fields).length + (card.city ? 1 : 0) === 0) unread++;
            Object.assign(fields, card.fields);
            cityCard = card.city ?? cityCard;
          } catch {
            unread++;
          }
          setStatus({ kind: "reading", done: i + 1, total: files.length });
        }
      } finally {
        void worker.terminate();
      }
      const city = cityCard ? await lookupCity(cityCard).catch(() => null) : null;
      if (city) fields.city = city;

      const fill = keepEdits(latest.current, before, fields);
      if (Object.keys(fields).length === 0 && !cityCard) return setStatus({ kind: "failed" });
      setTwin((p) => ({ ...p, ...keepEdits(p, before, fill) }));
      setStatus({ kind: "done", filled: Object.keys(fill).length, unread, skipped, cityMissed: cityCard != null && !city });
    } catch {
      setStatus({ kind: "failed" });
    }
  }

  return { status, read };
}

export function ScreenshotFill({ status, read }: ReturnType<typeof useScreenshotFill>) {
  const S = t.find.screenshot;
  const input = useRef<HTMLInputElement>(null);
  const statusId = useId();

  const message = () => {
    if (!status) return S.hint;
    if (status.kind === "failed") return S.failed;
    if (status.kind === "reading") return fmt(S.progress, { x: status.done, y: status.total });
    return [
      status.filled ? fmt(status.filled === 1 ? S.filledOne : S.filled, { n: status.filled }) : "",
      status.cityMissed ? S.cityMissed : "",
      status.unread ? fmt(status.unread === 1 ? S.unreadOne : S.unread, { n: status.unread }) : "",
      status.skipped ? fmt(S.skipped, { n: MAX_FILES }) : "",
    ]
      .filter(Boolean)
      .join(" ") || S.hint;
  };

  const reading = status?.kind === "reading";
  return (
    <div className="rounded-md bg-black/30 p-3">
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) void read(files);
        }}
      />
      <button
        type="button"
        disabled={reading}
        aria-describedby={statusId}
        onClick={() => input.current?.click()}
        className="chip w-full bg-white text-black disabled:opacity-60"
      >
        {reading ? S.reading : S.button}
      </button>
      <p id={statusId} role="status" className="mt-2 text-xs text-white/80">
        {message()}
      </p>
    </div>
  );
}
