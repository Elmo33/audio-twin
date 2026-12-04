import type { Dot, MatchDots } from "@/lib/match";
import { fmt, t } from "@/lib/copy";

/** Delay between dots as they pop in, so a full row fills in about half a second. */
const STEP_MS = 45;

/**
 * A match as dots instead of a percentage, like the "is it real?" card on the home page: green agrees,
 * red disagrees, an empty ring couldn't be compared. "About them" and "Music" are drawn as two groups,
 * since a twin needs both. Read out as one line ("7 of 12 match, 2 don't").
 */
export function Dots({
  dots,
  size = "sm",
  labelled = false,
  stacked = false,
}: {
  dots: MatchDots;
  size?: "sm" | "lg";
  /** names the two groups above them */
  labelled?: boolean;
  /** the two groups one above the other, for narrow spots like the best-match tile */
  stacked?: boolean;
}) {
  const label = fmt(dots.bad ? t.dots.labelBad : t.dots.label, { ok: dots.ok, bad: dots.bad, max: dots.max });
  const group = (list: Dot[], start: number, name: string) => (
    <span className="flex flex-col gap-1">
      {labelled && <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">{name}</span>}
      <span className={`flex ${size === "lg" ? "gap-1" : "gap-[3px]"}`}>
        {list.map((d, i) => (
          <DotMark key={i} dot={d} size={size} delay={(start + i) * STEP_MS} />
        ))}
      </span>
    </span>
  );
  return (
    <span
      role="img"
      aria-label={label}
      className={`flex ${stacked ? "flex-col gap-2" : `flex-wrap items-end ${size === "lg" ? "gap-x-3 gap-y-2" : "gap-2"}`}`}
    >
      {group(dots.about, 0, t.dots.about)}
      {!stacked && <span aria-hidden className={`w-px bg-white/30 ${size === "lg" ? "h-5" : "h-3"}`} />}
      {group(dots.music, dots.about.length, t.dots.music)}
    </span>
  );
}

function DotMark({ dot, size, delay }: { dot: Dot; size: "sm" | "lg"; delay: number }) {
  const box = size === "lg" ? "h-5 w-5 text-[11px]" : "h-[11px] w-[11px] text-[8px]";
  if (dot === "none") {
    return <span className={`${box} shrink-0 rounded-full border-white/30 ${size === "lg" ? "border-2" : "border-[1.5px]"}`} />;
  }
  // The red ones carry a ✕ at every size, so they don't rely on colour alone; green gets its ✓ when there's room.
  return (
    <span
      className={`dot-pop flex shrink-0 items-center justify-center rounded-full font-black leading-none ${box} ${
        dot === "ok" ? "bg-accent text-black" : "bg-danger text-[#2a0b0f]"
      }`}
      style={{ animationDelay: `${delay}ms` }}
    >
      {dot === "bad" ? "✕" : size === "lg" ? "✓" : null}
    </span>
  );
}
