"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CitySearchError, cityQuery, searchCities } from "@/lib/cities";
import { t } from "@/lib/copy";
import { CITY_SEARCH_TIMEOUT_MS, jitter, retryAfterSeconds } from "@/lib/retry";
import type { City } from "@/lib/types";

const cache = new Map<string, City[]>();
// After a failed search, every picker on the page stops fetching search shards until this time, so
// typing during an outage doesn't send a request per pause. Cached answers still show.
let blockedUntil = 0;
// A search normally answers in well under a second. One that takes CITY_SEARCH_TIMEOUT_MS is treated as
// an outage, rather than leaving the picker waiting on a request that may never answer.

const flag = (cc: string) =>
  String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));

/** "Woodbridge, Canada" → town and country, to start the "can't find it" report from what was typed. */
const splitQuery = (text: string) => {
  const [name = "", ...rest] = text.split(",").map((s) => s.trim());
  return { name, country: rest.filter(Boolean).at(-1) ?? "", region: rest.length > 1 ? rest[0] : "" };
};

const where = (c: City) => (c.region && c.region !== c.name ? `${c.region}, ${c.country}` : c.country);

export function CityPicker({
  value,
  onChange,
  placeholder,
  required,
}: {
  value: City | null;
  onChange: (c: City | null) => void;
  placeholder: string;
  required?: boolean;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<City[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // The search failed (as opposed to finding nothing), and whether Retry is still cooling down.
  const [failed, setFailed] = useState(false);
  const [cooling, setCooling] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const coolTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seq = useRef(0);
  // The search in flight, aborted once a newer one replaces it so obsolete requests don't keep running.
  const inflight = useRef<AbortController>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const touch = useRef<{ y: number; moved: boolean } | null>(null);
  const listId = useId();
  // The "can't find my city" form, filled from what was typed, or null when it isn't showing.
  const [report, setReport] = useState<{ name: string; country: string; region: string } | null>(null);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(coolTimer.current);
      inflight.current?.abort();
    },
    [],
  );

  // Closing on blur breaks taps on mobile: the keyboard collapses and the list
  // unmounts before the click lands. Close only on a press outside the picker.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function search(text: string) {
    setQ(text);
    setReport(null);
    setActive(-1);
    clearTimeout(timer.current);
    inflight.current?.abort();
    const id = ++seq.current;
    if (text.trim().length < 2) {
      setResults([]);
      setFailed(false);
      setOpen(false);
      return;
    }
    const key = cityQuery(text);
    const show = (data: City[]) => {
      if (id !== seq.current) return;
      setResults(data);
      setFailed(false);
      setOpen(true);
    };
    // Shown instead of "No match", which would tell people their city doesn't exist.
    const showFailure = () => {
      if (id !== seq.current) return;
      setResults([]);
      setFailed(true);
      setOpen(true);
      const wait = blockedUntil - Date.now();
      if (wait > 0) {
        setCooling(true);
        clearTimeout(coolTimer.current);
        coolTimer.current = setTimeout(() => setCooling(false), wait);
      }
    };
    const hit = cache.get(key);
    if (hit) return show(hit);
    if (Date.now() < blockedUntil) return showFailure();
    timer.current = setTimeout(async () => {
      let retryAfter: string | null = null;
      // Only a network error, a timeout or a 502/503/504 means the service is struggling. A 500 is a bug
      // that retrying won't fix, and a 4xx or a bad body isn't the service either, so none of those
      // pause the other pickers.
      let outage: boolean;
      const ctrl = new AbortController();
      inflight.current = ctrl;
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        ctrl.abort();
      }, CITY_SEARCH_TIMEOUT_MS);
      try {
        // Static shards from the CDN (see lib/cities.ts): no function or database behind the search.
        const data = await searchCities(key, ctrl.signal);
        cache.set(key, data);
        show(data);
      } catch (err) {
        // Replaced by a newer search or the picker went away: nothing failed.
        if (ctrl.signal.aborted && !timedOut) return;
        if (err instanceof CitySearchError) {
          retryAfter = err.retryAfter;
          outage = err.status === 502 || err.status === 503 || err.status === 504;
        } else outage = !(err instanceof SyntaxError); // a bad body isn't the service struggling
        // An outage blocks further searches, even if it arrives as the user types on: showFailure only
        // skips showing a stale one.
        if (outage) blockedUntil = Date.now() + jitter(retryAfterSeconds(retryAfter)) * 1000;
        showFailure();
      } finally {
        clearTimeout(timeout);
        if (inflight.current === ctrl) inflight.current = undefined;
      }
    }, 300);
  }

  function pick(c: City) {
    seq.current++;
    clearTimeout(timer.current);
    inflight.current?.abort();
    // The next search starts clean: no leftover failure notice or disabled Retry.
    clearTimeout(coolTimer.current);
    setFailed(false);
    setCooling(false);
    onChange(c);
    setReport(null);
    setQ("");
    setResults([]);
    setOpen(false);
    setActive(-1);
  }

  function startReport() {
    setOpen(false);
    setReport(splitQuery(q));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (results.length > 0) pick(results[active >= 0 ? active : 0]);
      return;
    }
    // Closes the "No match" and failure notices too, not just the list.
    if (e.key === "Escape") {
      if (open) setOpen(false);
      return;
    }
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i <= 0 ? results.length - 1 : i - 1));
    }
  }

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md bg-black/30 px-3 py-3 ring-1 ring-white/10">
        <span className="min-w-0 truncate font-semibold">
          {flag(value.country)} {value.name}, {where(value)}
        </span>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="shrink-0 rounded px-1 text-sm font-bold text-white/80 hover:text-white"
        >
          {t.find.labels.change}
        </button>
      </div>
    );
  }

  return (
    <div ref={root} className="relative">
      <input
        className="field"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-required={required || undefined}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        value={q}
        placeholder={placeholder}
        onChange={(e) => search(e.target.value)}
        onKeyDown={onKeyDown}
        // Brings back the failure notice and its Retry too, not only results.
        onFocus={() => (results.length > 0 || failed) && setOpen(true)}
        enterKeyHint="done"
        name={`place-search-${listId}`}
        // Chrome ignores "off" for fields it thinks are addresses and overlays its own autofill.
        autoComplete="one-time-code"
        data-1p-ignore
        data-lpignore="true"
        autoCorrect="off"
        spellCheck={false}
      />
      {open && results.length > 0 && (
        <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-md bg-highlight shadow-2xl">
          <ul id={listId} role="listbox" className="max-h-72 overflow-auto py-1">
            {results.map((c, i) => (
              <li
                key={c.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                // Mouse picks on press and touch on lift (unless the finger scrolled the list), so
                // nothing depends on a click that can be lost when the keyboard or layout shifts.
                // Cancelling touchend also stops the follow-up click from hitting what replaces the list.
                onPointerDown={(e) => {
                  if (e.pointerType !== "mouse") return;
                  e.preventDefault();
                  pick(c);
                }}
                onTouchStart={(e) => {
                  touch.current = { y: e.touches[0].clientY, moved: false };
                }}
                onTouchMove={(e) => {
                  if (touch.current && Math.abs(e.touches[0].clientY - touch.current.y) > 8) touch.current.moved = true;
                }}
                onTouchEnd={(e) => {
                  const tap = touch.current && !touch.current.moved;
                  touch.current = null;
                  if (!tap) return;
                  e.preventDefault();
                  pick(c);
                }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(c)}
                className={`cursor-pointer px-3 py-3 ${i === active ? "bg-subtle" : "hover:bg-subtle"}`}
              >
                {flag(c.country)} <span className="font-semibold">{c.name}</span>
                <span className="text-muted">, {where(c)}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            // Same tap handling as the options above, so the click isn't lost when the keyboard closes.
            onMouseDown={(e) => e.preventDefault()}
            onTouchStart={(e) => {
              touch.current = { y: e.touches[0].clientY, moved: false };
            }}
            onTouchMove={(e) => {
              if (touch.current && Math.abs(e.touches[0].clientY - touch.current.y) > 8) touch.current.moved = true;
            }}
            onTouchEnd={(e) => {
              const tap = touch.current && !touch.current.moved;
              touch.current = null;
              if (!tap) return;
              e.preventDefault();
              startReport();
            }}
            onClick={startReport}
            className="w-full border-t border-white/10 px-3 py-3 text-left text-sm text-muted hover:bg-subtle hover:text-white"
          >
            {t.find.labels.reportAsk} <span className="font-bold underline">{t.find.labels.reportOpen}</span>
          </button>
        </div>
      )}
      {open && failed && (
        <p role="status" className="mt-1 text-sm text-white/80">
          {t.outage.citySearch}{" "}
          <button
            type="button"
            onClick={() => search(q)}
            disabled={cooling}
            className="rounded font-bold underline disabled:no-underline disabled:opacity-50"
          >
            {t.outage.citySearchRetry}
          </button>
        </p>
      )}
      {open && !failed && results.length === 0 && !report && (
        <p role="status" className="mt-1 text-sm text-white/80">
          {t.find.labels.noCity}{" "}
          <button
            type="button"
            onClick={startReport}
            className="rounded font-bold underline"
          >
            {t.find.labels.reportOpen}
          </button>
        </p>
      )}
      {report && <ReportCity initial={report} onClose={() => setReport(null)} />}
    </div>
  );
}

type ReportState = "idle" | "sending" | "sent" | "missing" | "limited" | "failed";

/** Sends a place the search doesn't have to /api/city-report, so it can be added to the list. */
function ReportCity({
  initial,
  onClose,
}: {
  initial: { name: string; country: string; region: string };
  onClose: () => void;
}) {
  const [f, setF] = useState(initial);
  const [state, setState] = useState<ReportState>("idle");
  const L = t.find.labels;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((v) => ({ ...v, [k]: e.target.value }));

  async function send() {
    if (f.name.trim().length < 2 || f.country.trim().length < 2) return setState("missing");
    setState("sending");
    try {
      const res = await fetch("/api/city-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(f),
        signal: AbortSignal.timeout?.(15_000),
      });
      setState(res.ok ? "sent" : res.status === 429 ? "limited" : res.status === 422 ? "missing" : "failed");
    } catch {
      setState("failed");
    }
  }

  if (state === "sent")
    return (
      <p role="status" className="mt-2 rounded-md bg-black/30 p-3 text-sm">
        {L.reportThanks}
      </p>
    );

  const field = "field mt-1 py-2 text-sm";
  return (
    <div className="mt-2 space-y-2 rounded-md bg-black/30 p-3 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <label className="block font-bold">
          {L.reportCity}
          <input className={field} value={f.name} maxLength={80} onChange={set("name")} autoComplete="off" />
        </label>
        <label className="block font-bold">
          {L.reportCountry}
          <input className={field} value={f.country} maxLength={60} onChange={set("country")} autoComplete="off" />
        </label>
      </div>
      <label className="block font-bold">
        {L.reportRegion} <span className="font-normal text-white/70">({t.find.optional})</span>
        <input className={field} value={f.region} maxLength={80} onChange={set("region")} autoComplete="off" />
      </label>
      {state !== "idle" && state !== "sending" && (
        <p role="alert" className="text-danger">
          {state === "missing" ? L.reportMissing : state === "limited" ? L.reportLimited : L.reportFailed}
        </p>
      )}
      <div className="flex items-center justify-end gap-3">
        <button type="button" onClick={onClose} className="rounded font-bold text-white/80 hover:text-white">
          {L.reportCancel}
        </button>
        <button type="button" onClick={send} disabled={state === "sending"} className="btn-primary py-2 text-sm">
          {state === "sending" ? L.reportSending : L.reportSend}
        </button>
      </div>
    </div>
  );
}
