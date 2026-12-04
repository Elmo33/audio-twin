"use client";

import { useEffect, useId, useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from "react";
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
  // Everything from this site (scripts/ocr-assets.mjs), never Tesseract.js's default CDN. Absolute
  // URLs, because the worker starts from a blob: URL that has no base to resolve a path against.
  const base = `${location.origin}/ocr`;
  const created = createWorker("eng", undefined, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    errorHandler: (err) => fail(err),
  });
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

function ImageIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <circle cx="9" cy="9" r="1.75" />
      <path d="m21 15-4.5-4.5L6 21" />
    </svg>
  );
}

const images = (files: FileList | null | undefined) => [...(files ?? [])].filter((f) => f.type.startsWith("image/"));

/** The dragged items, if they're files (not text or a link dragged from another tab). */
const draggingFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

export function ScreenshotFill({ status, read }: ReturnType<typeof useScreenshotFill>) {
  const S = t.find.screenshot;
  const input = useRef<HTMLInputElement>(null);
  const statusId = useId();
  const [over, setOver] = useState(false);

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
  const pick = () => !reading && input.current?.click();

  // A screenshot copied to the clipboard can be pasted anywhere on the step. Only images are taken,
  // so pasting text into a field works as before.
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  });
  useEffect(() => {
    if (reading) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = images(e.clipboardData?.files);
      if (!files.length) return;
      e.preventDefault();
      void readRef.current(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [reading]);
  return (
    // The whole box is a drop target on desktop and opens the file picker when clicked; the button
    // inside is what keyboards and screen readers use.
    <div
      onClick={pick}
      onDragEnter={(e) => {
        if (!draggingFiles(e) || reading) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragOver={(e) => {
        if (!draggingFiles(e) || reading) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!draggingFiles(e)) return;
        e.preventDefault();
        setOver(false);
        if (reading) return;
        const files = images(e.dataTransfer.files);
        if (files.length) void read(files);
      }}
      className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-md border-2 border-dashed px-4 py-4 text-center transition ${
        over ? "border-white bg-white/15" : "border-white/35 bg-black/15 hover:border-white/70 hover:bg-black/25"
      } ${reading ? "cursor-progress" : ""}`}
    >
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
        onClick={(e) => {
          e.stopPropagation();
          pick();
        }}
        className="flex items-center gap-2 font-bold disabled:opacity-60"
      >
        <ImageIcon />
        {reading ? S.reading : over ? S.drop : S.button}
      </button>
      <p id={statusId} role="status" className="text-xs text-white/75">
        {message()}
      </p>
    </div>
  );
}
