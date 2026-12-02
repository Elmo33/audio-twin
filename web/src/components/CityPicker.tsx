"use client";

import { useEffect, useId, useRef, useState } from "react";
import { t } from "@/lib/copy";
import type { City } from "@/lib/types";

const cache = new Map<string, City[]>();

const flag = (cc: string) =>
  String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));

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
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seq = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const touch = useRef<{ y: number; moved: boolean } | null>(null);
  const listId = useId();

  useEffect(() => () => clearTimeout(timer.current), []);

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
    setActive(-1);
    clearTimeout(timer.current);
    const id = ++seq.current;
    if (text.trim().length < 2) {
      setResults([]);
      setOpen(false);
      return;
    }
    const key = text.split(",")[0].trim().toLowerCase();
    const show = (data: City[]) => {
      if (id !== seq.current) return;
      setResults(data);
      setOpen(true);
    };
    const hit = cache.get(key);
    if (hit) return show(hit);
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/cities?q=${encodeURIComponent(key)}`);
        if (!res.ok) throw new Error(String(res.status));
        const data: City[] = await res.json();
        cache.set(key, data);
        show(data);
      } catch {
        if (id === seq.current) setResults([]);
      }
    }, 300);
  }

  function pick(c: City) {
    seq.current++;
    onChange(c);
    setQ("");
    setResults([]);
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (results.length > 0) pick(results[active >= 0 ? active : 0]);
      return;
    }
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === "Escape") {
      setOpen(false);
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
        onFocus={() => results.length && setOpen(true)}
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
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-md bg-highlight py-1 shadow-2xl">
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
      )}
      {open && results.length === 0 && (
        <p role="status" className="mt-1 text-sm text-white/80">
          {t.find.labels.noCity}
        </p>
      )}
    </div>
  );
}
