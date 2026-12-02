"use client";

import type { ReactNode } from "react";

export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <span className="mb-2 flex items-baseline justify-between text-sm font-bold">
      {children}
      {hint && <span className="text-xs font-normal text-white/60">{hint}</span>}
    </span>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <Label hint={hint}>{label}</Label>
      {children}
    </label>
  );
}

export function Chips<T extends string | number>({
  options,
  value,
  onChange,
  render,
}: {
  options: readonly T[];
  value: T | null;
  onChange: (v: T | null) => void;
  render?: (v: T) => string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const active = o === value;
        return (
          <button
            key={String(o)}
            type="button"
            onClick={() => onChange(active ? null : o)}
            className={`chip ${active ? "bg-white text-black" : "bg-black/30 text-white hover:bg-black/50"}`}
          >
            {render ? render(o) : String(o)}
          </button>
        );
      })}
    </div>
  );
}

export function Text({
  value,
  onChange,
  placeholder,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  placeholder?: string;
}) {
  return (
    <input
      className="field"
      value={value ?? ""}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value || null)}
    />
  );
}

export function Num({
  value,
  onChange,
  placeholder,
  min,
  max,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  min?: number;
  max?: number;
}) {
  return (
    <input
      className="field"
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={value ?? ""}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}
