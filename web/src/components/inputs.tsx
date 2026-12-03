"use client";

import { useId, type ReactNode } from "react";
import { t } from "@/lib/copy";

export type Req = "required" | "optional" | "counts";

function Badge({ req }: { req: Req }) {
  const text = req === "required" ? t.find.required : req === "optional" ? t.find.optional : t.find.labels.countsToward;
  return (
    <span
      className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
        req === "required" ? "bg-white text-black" : "bg-black/30 text-white/80"
      }`}
    >
      {text}
    </span>
  );
}

/** `hint` is a short aside next to the label; `help` is a full sentence under it (e.g. where to find the value). */
export function Label({
  children,
  hint,
  help,
  req,
  id,
}: {
  children: ReactNode;
  hint?: string;
  help?: string;
  req?: Req;
  id?: string;
}) {
  return (
    <span id={id} className="mb-2 block">
      <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm font-bold">
        <span className="flex items-center">
          {children}
          {req && <Badge req={req} />}
        </span>
        {hint && <span className="text-xs font-normal text-white/70">{hint}</span>}
      </span>
      {help && <span className="mt-1 block text-xs text-white/85">{help}</span>}
    </span>
  );
}

export function Field({
  label,
  hint,
  help,
  req,
  children,
}: {
  label: string;
  hint?: string;
  help?: string;
  req?: Req;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <Label hint={hint} help={help} req={req}>
        {label}
      </Label>
      {children}
    </label>
  );
}

export function ChipField<T extends string>({
  label,
  help,
  req,
  options,
  value,
  onChange,
  render,
}: {
  label: string;
  help?: string;
  req?: Req;
  options: readonly T[];
  value: T | string | null;
  onChange: (v: T | null) => void;
  render: (v: T) => string;
}) {
  const id = useId();
  return (
    <div>
      <Label id={id} help={help} req={req}>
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
