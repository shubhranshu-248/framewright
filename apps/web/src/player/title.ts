import type { TitleStyle } from "@framewright/engine-wasm";
import { pictureImage } from "./pictures";

/**
 * Titles are drawn with the 2D canvas text engine (proper shaping for every
 * script, including Devanagari) into a transparent frame-sized canvas, which
 * the compositor then blends like any other layer. Each look is drawn once
 * and reused while it stays on screen.
 */
const cache = new Map<string, HTMLCanvasElement>();
const CACHE_MAX = 16;

/** The look fields with their defaults filled in (older projects lack them). */
export function titleLook(style: TitleStyle): Required<Pick<TitleStyle, "font" | "weight" | "align" | "outline">> {
  return { font: style.font ?? "sans", weight: style.weight ?? 600, align: style.align ?? "center", outline: style.outline ?? 0 };
}

const FAMILY: Record<"sans" | "serif" | "mono", string> = {
  sans: `"Space Grotesk", "Noto Sans Devanagari", system-ui, sans-serif`,
  serif: `Georgia, "Times New Roman", "Noto Serif Devanagari", "Noto Sans Devanagari", serif`,
  mono: `"JetBrains Mono", "Noto Sans Devanagari", ui-monospace, monospace`,
};

export function titleFont(style: TitleStyle, frameHeight: number): string {
  const px = Math.max(1, Math.round((style.size * frameHeight) / 1080));
  const look = titleLook(style);
  return `${look.weight} ${px}px ${FAMILY[look.font]}`;
}

export function renderTitle(style: TitleStyle, width: number, height: number): HTMLCanvasElement {
  const key = `${width}x${height}|${JSON.stringify(style)}`;
  const hit = cache.get(key);
  if (hit) {
    // Keep recently used titles at the back of the eviction order.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx) drawTitle(ctx, style, width, height);
  cache.set(key, canvas);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return canvas;
}

const solids = new Map<string, HTMLCanvasElement>();

/** A frame-sized canvas of one colour (for dips to black or white). */
export function renderSolid(color: string, width: number, height: number): HTMLCanvasElement {
  const key = `${width}x${height}|${color}`;
  let c = solids.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, width, height);
    }
    if (solids.size > 8) solids.clear();
    solids.set(key, c);
  }
  return c;
}

/** Layers the app draws itself (titles, solid colours) rather than decodes. */
type Drawable = { title: TitleStyle | null; solid?: string | undefined; picture?: string | undefined; adjust?: boolean | undefined };

let adjustPlaceholder: HTMLCanvasElement | null = null;

/** The layer's picture for titles, colours and stills; null while a still is still loading. */
export function drawnImage(hit: Drawable, width: number, height: number): HTMLCanvasElement | null {
  if (hit.title) return renderTitle(hit.title, width, height);
  if (hit.solid) return renderSolid(hit.solid, width, height);
  if (hit.picture) return pictureImage(hit.picture, width, height);
  // Adjustment layers have no picture; the compositor reads the layers below.
  if (hit.adjust) {
    adjustPlaceholder ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 });
    return adjustPlaceholder;
  }
  return null;
}

export function isDrawn(hit: Drawable): boolean {
  return !!hit.title || !!hit.solid || !!hit.picture || !!hit.adjust;
}

export function drawTitle(ctx: CanvasRenderingContext2D, style: TitleStyle, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
  const lines = style.text.split("\n");
  ctx.font = titleFont(style, height);
  const look = titleLook(style);
  ctx.textAlign = look.align;
  ctx.textBaseline = "middle";
  const px = Math.max(1, (style.size * height) / 1080);
  const lineH = px * 1.2;
  const cx = (style.x / 1000) * width;
  const cy = (style.y / 1000) * height;
  const top = cy - (lineH * (lines.length - 1)) / 2;
  if (style.backdrop) {
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const padX = px * 0.45;
    const padY = px * 0.25;
    // The box starts where the text does for each alignment.
    const left = look.align === "left" ? cx : look.align === "right" ? cx - w : cx - w / 2;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.beginPath();
    ctx.roundRect(left - padX, top - lineH / 2 - padY, w + padX * 2, lineH * lines.length + padY * 2, px * 0.15);
    ctx.fill();
  } else {
    // A soft shadow keeps plain text readable on bright footage.
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = px * 0.12;
    ctx.shadowOffsetY = px * 0.04;
  }
  if (look.outline > 0) {
    // Outline under the fill, so the letters keep their full shape.
    ctx.lineWidth = ((look.outline * height) / 1080) * 2;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0,0,0,0.9)";
    if (style.wordsShown === undefined) lines.forEach((l, i) => ctx.strokeText(l, cx, top + i * lineH));
    else eachWord(ctx, lines, cx, top, lineH, look.align, (word, x, y, i) => i < style.wordsShown! && ctx.strokeText(word, x, y));
    ctx.shadowColor = "transparent";
  }
  ctx.fillStyle = style.color;
  if (style.wordsShown === undefined && style.activeWord === undefined) {
    lines.forEach((l, i) => ctx.fillText(l, cx, top + i * lineH));
  } else {
    const shown = style.wordsShown ?? Infinity;
    const active = style.activeWord ?? -1;
    eachWord(ctx, lines, cx, top, lineH, look.align, (word, x, y, i) => {
      if (i >= shown) return;
      ctx.fillStyle = i === active ? KARAOKE_COLOR : style.color;
      ctx.fillText(word, x, y);
    });
  }
  ctx.shadowColor = "transparent";
}

/** Brand amber for the spoken word of karaoke captions. */
export const KARAOKE_COLOR = "#F0A63A";

/**
 * Visit each word of the caption where it sits when the whole line is laid
 * out, so words drawn one at a time (word-by-word or karaoke captions) keep
 * their places and nothing shifts as more appear.
 */
function eachWord(
  ctx: CanvasRenderingContext2D,
  lines: readonly string[],
  cx: number,
  top: number,
  lineH: number,
  align: CanvasTextAlign,
  paint: (word: string, x: number, y: number, index: number) => unknown,
): void {
  ctx.textAlign = "left";
  let index = 0;
  lines.forEach((line, li) => {
    const w = ctx.measureText(line).width;
    let x = align === "left" ? cx : align === "right" ? cx - w : cx - w / 2;
    // Spaces and words in turn, measured as runs of the line so kerning matches.
    for (const part of line.split(/(\s+)/)) {
      if (!part) continue;
      const pw = ctx.measureText(part).width;
      if (!/^\s+$/.test(part)) paint(part, x, top + li * lineH, index++);
      x += pw;
    }
  });
  ctx.textAlign = align;
}
