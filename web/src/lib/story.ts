import type { SharePayload } from "./share";

export const STORY_W = 1080;
export const STORY_H = 1920;
const PAD = 96;
const MAX_W = STORY_W - PAD * 2;

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
const graphemes = (s: string) => (segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s));

/** Word wrap that also breaks words with no spaces (long names, CJK) at grapheme boundaries. */
export function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  const push = () => {
    if (line) lines.push(line);
    line = "";
  };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    push();
    if (ctx.measureText(word).width <= maxWidth) {
      line = word;
      continue;
    }
    for (const g of graphemes(word)) {
      if (ctx.measureText(line + g).width > maxWidth) push();
      line += g;
    }
  }
  push();
  return lines;
}

/** Wraps a "a · b · c" list between items where possible, so a fact like "joined 2019" stays on one line. */
export function wrapParts(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const part of text.split(" · ")) {
    const candidate = line ? `${line} · ${part}` : part;
    if (!line || ctx.measureText(candidate).width <= maxWidth) line = candidate;
    else {
      lines.push(line);
      line = part;
    }
  }
  if (line) lines.push(line);
  return lines.flatMap((l) => (ctx.measureText(l).width <= maxWidth ? [l] : wrap(ctx, l, maxWidth)));
}

/** Largest font size (stepping down) at which `text` fits in `maxLines`. */
function fit(
  ctx: CanvasRenderingContext2D,
  text: string,
  family: string,
  weight: number,
  from: number,
  to: number,
  maxLines: number,
) {
  for (let size = from; size >= to; size -= 4) {
    ctx.font = `${weight} ${size}px ${family}`;
    const lines = wrap(ctx, text, MAX_W);
    if (lines.length <= maxLines) return { size, lines };
  }
  ctx.font = `${weight} ${to}px ${family}`;
  return { size: to, lines: wrap(ctx, text, MAX_W) };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

/** Draws the 1080×1920 Story locally. Nothing is uploaded. */
export async function renderStory(story: SharePayload["story"]): Promise<Blob> {
  if (typeof document !== "undefined" && document.fonts) await document.fonts.ready;
  const base = typeof document !== "undefined" ? getComputedStyle(document.body).fontFamily : "";
  const family = `${base || "system-ui"}, system-ui, "Noto Sans", "Noto Sans CJK JP", "Noto Sans Arabic", sans-serif`;

  const canvas = document.createElement("canvas");
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");

  const bg = ctx.createLinearGradient(0, 0, STORY_W, STORY_H);
  bg.addColorStop(0, "#7b2ff7");
  bg.addColorStop(0.5, "#c23cc9");
  bg.addColorStop(1, "#ff6a3d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, STORY_W, STORY_H);

  ctx.globalAlpha = 0.35;
  ctx.fillStyle = "#1ed760";
  ctx.beginPath();
  ctx.arc(STORY_W - 80, 220, 320, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.fillStyle = "#1ed760";
  ctx.beginPath();
  ctx.arc(PAD + 30, 190, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = "#ff6ad5";
  ctx.beginPath();
  ctx.arc(PAD + 64, 190, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.font = `800 48px ${family}`;
  ctx.fillText("audio twin", PAD + 116, 192);

  ctx.textBaseline = "alphabetic";
  // Measure the twin-card box first, so the headline can make room and nothing runs into the footer.
  const hasCard = Boolean((story.city || story.facts) && story.cityCaption);
  ctx.font = `600 44px ${family}`;
  const cap = hasCard ? wrap(ctx, story.cityCaption!, MAX_W - 80) : [];
  let city = story.city ? fit(ctx, story.city, family, 900, 112, 56, 2) : { size: 0, lines: [] as string[] };
  if (story.city && city.lines.length > 2) city = fit(ctx, story.city, family, 900, 52, 36, 3);
  city = { ...city, lines: city.lines.slice(0, 3) };
  ctx.font = `800 52px ${family}`;
  const facts = story.facts ? wrapParts(ctx, story.facts, MAX_W - 20).slice(0, 3) : [];
  const boxH = hasCard
    ? 60 + cap.length * 56 + 20 + city.lines.length * city.size * 1.1 + (facts.length ? 30 + facts.length * 66 : 0) + 40
    : 0;

  const TOP = 300;
  const BOTTOM = STORY_H - 420;
  const gap = hasCard ? 80 : 0;
  let msg = fit(ctx, story.message, family, 900, 120, 72, 6);
  for (let size = msg.size; size >= 56 && msg.lines.length * msg.size * 1.05 + gap + boxH > BOTTOM - TOP; size -= 8) {
    msg = fit(ctx, story.message, family, 900, size, size, 8);
  }
  const blockH = msg.lines.length * msg.size * 1.05 + gap + boxH;
  let y = Math.max(TOP, Math.min(560, BOTTOM - blockH));
  ctx.fillStyle = "#fff";
  ctx.font = `900 ${msg.size}px ${family}`;
  for (const line of msg.lines) {
    y += msg.size * 1.05;
    ctx.fillText(line, PAD, y);
  }

  if (hasCard) {
    y += gap;
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    roundRect(ctx, PAD - 32, y, MAX_W + 64, boxH, 40);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = `600 44px ${family}`;
    let cy = y + 60;
    for (const line of cap) {
      cy += 44;
      ctx.fillText(line, PAD, cy);
      cy += 12;
    }
    ctx.fillStyle = "#fff";
    ctx.font = `900 ${city.size}px ${family}`;
    cy += 20;
    for (const line of city.lines) {
      cy += city.size;
      ctx.fillText(line, PAD, cy);
      cy += city.size * 0.1;
    }
    if (facts.length) {
      cy += 30;
      ctx.fillStyle = "#fff";
      ctx.font = `800 52px ${family}`;
      for (const line of facts) {
        cy += 52;
        ctx.fillText(line, PAD, cy);
        cy += 14;
      }
    }
  }

  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.font = `600 48px ${family}`;
  ctx.fillText(story.findAt, PAD, STORY_H - 330);
  const host = fit(ctx, story.host, family, 800, 64, 36, 1);
  ctx.font = `800 ${host.size}px ${family}`;
  const hostW = Math.min(ctx.measureText(story.host).width, MAX_W - 40);
  ctx.fillStyle = "#fff";
  roundRect(ctx, PAD - 8, STORY_H - 290, hostW + 80, host.size + 72, (host.size + 72) / 2);
  ctx.fillStyle = "#121212";
  ctx.textBaseline = "middle";
  ctx.fillText(story.host, PAD + 32, STORY_H - 290 + (host.size + 72) / 2, MAX_W - 40);

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encoding failed"))), "image/png"),
  );
}
