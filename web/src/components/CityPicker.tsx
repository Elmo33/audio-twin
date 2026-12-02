"use client";

import { useEffect, useRef, useState } from "react";
import type { City } from "@/lib/types";

const flag = (cc: string) =>
  String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));

export function CityPicker({
  value,
  onChange,
  placeholder,
}: {
  value: City | null;
  onChange: (c: City | null) => void;
  placeholder: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<City[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function search(text: string) {
    setQ(text);
    clearTimeout(timer.current);
    if (text.trim().length < 2) {
      setResults([]);
      return;
    }
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/cities?q=${encodeURIComponent(text)}`);
      setResults(await res.json());
      setOpen(true);
    }, 180);
  }

  if (value) {
    return (
      <div className="flex items-center justify-between rounded-md bg-black/30 px-3 py-3 ring-1 ring-white/10">
        <span className="font-semibold">
          {flag(value.country)} {value.name}, {value.country}
        </span>
        <button type="button" onClick={() => onChange(null)} className="text-sm font-bold text-white/70 hover:text-white">
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <input
        className="field"
        value={q}
        placeholder={placeholder}
        onChange={(e) => search(e.target.value)}
        onFocus={() => results.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        autoComplete="off"
      />
      {open && results.length > 0 && (
        <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-md bg-highlight py-1 shadow-2xl">
          {results.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="w-full px-3 py-2.5 text-left hover:bg-subtle"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(c);
                  setQ("");
                  setResults([]);
                  setOpen(false);
                }}
              >
                {flag(c.country)} <span className="font-semibold">{c.name}</span>
                <span className="text-muted">, {c.country}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
