"use client";

import { useId, type ReactNode } from "react";
import { t } from "@/lib/copy";

export type Req = "required" | "optional";

function Badge({ req }: { req: Req }) {
  const text = req === "required" ? t.find.required : t.find.optional;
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

export function Label({
  children,
  hint,
  info,
  req,
  id,
}: {
  children: ReactNode;
  hint?: string;
  info?: string;
  req?: Req;
  id?: string;
}) {
  return (
    <span id={id} className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm font-bold">
      <span className="flex items-center">
        {children}
        {req && <Badge req={req} />}
      </span>
      {(hint || info) && (
        <span className="flex items-center gap-1 text-xs font-normal text-white/70">
          {hint}
          {info && <InfoTip text={info} />}
        </span>
      )}
    </span>
  );
}

/** Small "i" icon that shows `text` on hover, keyboard focus or tap. */
export function InfoTip({ text }: { text: string }) {
  const id = useId();
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-describedby={id}
        aria-label="More info"
        className="flex h-4 w-4 items-center justify-center rounded-full border border-white/60 text-[10px] font-bold leading-none text-white/80 hover:border-white hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]"
      >
        i
      </button>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none invisible absolute right-0 top-full z-20 mt-2 w-64 rounded-md bg-black/90 p-3 text-left text-xs font-normal leading-snug text-white opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
      >
        {text}
      </span>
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
