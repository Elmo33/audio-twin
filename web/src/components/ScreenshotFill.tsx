"use client";

import { useId, useRef, useState } from "react";
import { fmt, t } from "@/lib/copy";
import { ocrLines, parseCardText, type CardRead } from "@/lib/cardText";
import type { City, Profile } from "@/lib/types";

type Status =
  | { kind: "reading"; done: number; total: number }
  | { kind: "done"; filled: number; unread: number; cityMissed: boolean }
  | { kind: "failed" };

const countryName = (cc: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(cc.toUpperCase())?.toLowerCase() ?? "";
  } catch {
    return "";
  }
};

/** Picks the GeoNames city the card means: same country when the card names one, else an exact name. */
async function lookupCity(card: NonNullable<CardRead["city"]>): Promise<City | null> {
  const res = await fetch(`/api/cities?q=${encodeURIComponent(card.name)}`);
  if (!res.ok) return null;
  const cities: City[] = await res.json();
  const name = card.name.toLowerCase();
  const country = card.country?.toLowerCase();
  const sameCountry = country ? cities.filter((c) => countryName(c.country) === country) : cities;
  return sameCountry.find((c) => c.name.toLowerCase() === name) ?? (country ? sameCountry[0] : null) ?? null;
}

// Tesseract misreads small or heavily compressed text (a 720px JPEG read "28" as "p:]").
// Upscaling narrow screenshots to a phone-sized width fixes that.
const OCR_WIDTH = 1080;

async function forOcr(file: File): Promise<File | HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap || bitmap.width >= OCR_WIDTH) return file;
  const scale = Math.min(3, OCR_WIDTH / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/**
 * Reads the twin's card from one or more Wrapped screenshots (profile, "How you're connected",
 * "From your twin's library") with Tesseract running in the browser, so images never leave the
 * device. The OCR engine loads only after screenshots are picked.
 */
export function ScreenshotFill({ onFill }: { onFill: (fields: Partial<Profile>) => void }) {
  const S = t.find.screenshot;
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const statusId = useId();

  async function read(files: File[]) {
    setStatus({ kind: "reading", done: 0, total: files.length });
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng");
      const fields: Partial<Profile> = {};
      let unread = 0;
      let cityCard: CardRead["city"] = null;
      try {
        for (const [i, file] of files.entries()) {
          const { data } = await worker.recognize(await forOcr(file), {}, { blocks: true });
          const card = parseCardText(data.text, ocrLines(data.blocks));
          if (!card.screen || Object.keys(card.fields).length + (card.city ? 1 : 0) === 0) unread++;
          Object.assign(fields, card.fields);
          cityCard = card.city ?? cityCard;
          setStatus({ kind: "reading", done: i + 1, total: files.length });
        }
      } finally {
        void worker.terminate();
      }
      const city = cityCard ? await lookupCity(cityCard).catch(() => null) : null;
      if (city) fields.city = city;

      const filled = Object.keys(fields).length;
      if (filled === 0) return setStatus({ kind: "failed" });
      onFill(fields);
      setStatus({ kind: "done", filled, unread, cityMissed: cityCard != null && !city });
    } catch {
      setStatus({ kind: "failed" });
    }
  }

  const message = () => {
    if (!status) return S.hint;
    if (status.kind === "failed") return S.failed;
    if (status.kind === "reading") return fmt(S.progress, { x: status.done, y: status.total });
    return [
      fmt(S.filled, { n: status.filled }),
      status.cityMissed ? S.cityMissed : "",
      status.unread ? fmt(S.unread, { n: status.unread }) : "",
    ]
      .filter(Boolean)
      .join(" ");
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
          const files = [...(e.target.files ?? [])].slice(0, 5);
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
