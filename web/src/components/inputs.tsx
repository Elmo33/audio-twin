"use client";

import { useId, type ReactNode } from "react";
import { t } from "@/lib/copy";

/** "key": optional, but one of the music fields a twin match needs (see MUSIC_FIELDS in match.ts). */
export type Req = "required" | "optional" | "counts" | "key";

function Badge({ req }: { req: Req }) {
  const text =
    req === "required"
      ? t.find.required
      : req === "optional"
        ? t.find.optional
        : req === "key"
          ? t.find.keyField
          : t.find.labels.countsToward;
  return (
    <span
      className={`ml-2 shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
        req === "required" ? "bg-white text-black" : req === "key" ? "bg-[#facc15] text-black" : "bg-black/30 text-white/80"
      }`}
    >
      {text}
    </span>
  );
}

export function Label({ children, hint, req, id }: { children: ReactNode; hint?: string; req?: Req; id?: string }) {
  return (
    <span id={id} className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm font-bold">
      <span className="flex items-center">
        {children}
        {req && <Badge req={req} />}
      </span>
      {hint && <span className="text-xs font-normal text-white/70">{hint}</span>}
    </span>
  );
}

export function Field({ label, hint, req, children }: { label: string; hint?: string; req?: Req; children: ReactNode }) {
  return (
    <label className="block">
      <Label hint={hint} req={req}>
        {label}
      </Label>
      {children}
    </label>
  );
}

export function ChipField<T extends string>({
  label,
  req,
  options,
  value,
  onChange,
  render,
}: {
  label: string;
  req?: Req;
  options: readonly T[];
  value: T | string | null;
  onChange: (v: T | null) => void;
  render: (v: T) => string;
}) {
  const id = useId();
  return (
    <div>
      <Label id={id} req={req}>
        {label}
      </Label>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-2">
        {options.map((o) => {
          const active = o === value;
          return (
            <button
              key={o}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(active ? null : o)}
              className={`chip ${active ? "bg-white text-black" : "bg-black/30 text-white hover:bg-black/50"}`}
            >
              {render(o)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Text({
  value,
  onChange,
  placeholder,
  required,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <input
      className="field"
      value={value ?? ""}
      placeholder={placeholder}
      aria-required={required || undefined}
      // Artist, song and genre names: phone autocorrect "fixes" them (SZA, Bon Iver) into words that
      // then fail to match, so it's off. Capitals don't matter for matching but look right.
      autoCorrect="off"
      spellCheck={false}
      autoCapitalize="words"
      enterKeyHint="next"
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
  required,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  min?: number;
  max?: number;
  required?: boolean;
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
      aria-required={required || undefined}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}
