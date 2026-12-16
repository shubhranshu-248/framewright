import { markStill } from "./still-images";
import type { TitleStyle } from "@framewright/engine-wasm";
import { pictureImage } from "./pictures";
import { LETTER_SECS, letters } from "./title-anim";
import { drawShape, hasShape } from "./shapes";
import { drawParticles } from "./particles";
import { drawVisual, hasVisual } from "./visualiser";
import { letterCentres, placeOnPath } from "./title-path";
import { makeCanvas } from "./canvas";
import { EMOJI_FONTS } from "./emoji";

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
  sans: `"Space Grotesk", "Noto Sans Devanagari", system-ui, ${EMOJI_FONTS}, sans-serif`,
  serif: `Georgia, "Times New Roman", "Noto Serif Devanagari", "Noto Sans Devanagari", ${EMOJI_FONTS}, serif`,
  mono: `"JetBrains Mono", "Noto Sans Devanagari", ui-monospace, ${EMOJI_FONTS}, monospace`,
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
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx) drawTitle(ctx, style, width, height);
  cache.set(key, markStill(canvas));
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return canvas;
}

const solids = new Map<string, HTMLCanvasElement>();

/** A frame-sized canvas of one colour (for dips to black or white). */
export function renderSolid(color: string, width: number, height: number): HTMLCanvasElement {
  const key = `${width}x${height}|${color}`;
  let c = solids.get(key);
  if (!c) {
    c = makeCanvas(width, height);
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, width, height);
    }
    if (solids.size > 8) solids.clear();
    solids.set(key, markStill(c));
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
    adjustPlaceholder ??= makeCanvas(1, 1);
    return adjustPlaceholder;
  }
  return null;
}

export function isDrawn(hit: Drawable): boolean {
  return !!hit.title || !!hit.solid || !!hit.picture || !!hit.adjust;
}

/** Shadow strength 0..100 of a title (60, the original soft shadow, when never set). */
export function shadowOf(style: TitleStyle): number {
  return style.shadow ?? 60;
}

/** Neon glow strength 0..1 of a title. */
export function glowOf(style: TitleStyle): number {
  return Math.min(100, Math.max(0, style.glow ?? 0)) / 100;
}

/**
 * Neon glow: the text drawn with a wide, then a tight halo in its own
 * colour, under the normal fill. `paint` draws the text once.
 */
export function glowPasses(ctx: CanvasRenderingContext2D, style: TitleStyle, px: number, paint: () => void): void {
  const g = glowOf(style);
  if (g <= 0) return;
  ctx.save();
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.shadowColor = style.color;
  ctx.fillStyle = style.color;
  ctx.strokeStyle = style.color;
  for (const [blur, alpha] of [[0.9, 0.55], [0.35, 0.85], [0.12, 1]] as const) {
    ctx.shadowBlur = px * blur * g;
    ctx.globalAlpha *= alpha;
    paint();
    ctx.globalAlpha /= alpha;
  }
  ctx.restore();
}

const easeOut = (x: number) => 1 - (1 - x) ** 3;

/**
 * Per-letter animation: the whole title is drawn once (so complex scripts
 * keep their shaping), then each letter's slice of it is placed with its
 * own fade and rise. Slices are cut at the widths of the text up to each
 * letter, measured as runs so kerning matches.
 */
function drawLetters(ctx: CanvasRenderingContext2D, style: TitleStyle, width: number, height: number): void {
  const { lettersAt, ...still } = style;
  const full = makeCanvas(width, height);
  const fctx = full.getContext("2d");
  ctx.clearRect(0, 0, width, height);
  if (!fctx || !lettersAt) return;
  drawTitle(fctx, { ...still, shape: "none", particles: "none", visual: "none" }, width, height);
  drawBehind(ctx, style, width, height);
  const lines = style.text.split("\n");
  ctx.font = titleFont(style, height);
  const look = titleLook(style);
  const px = Math.max(1, (style.size * height) / 1080);
  const lineH = px * 1.2;
  const cx = (style.x / 1000) * width;
  const top = (style.y / 1000) * height - (lineH * (lines.length - 1)) / 2;
  // Room for outline, shadow and backdrop around the letters.
  const pad = px * 0.6 + ((look.outline * height) / 1080) * 2;
  let k = 0;
  lines.forEach((line, li) => {
    const lw = ctx.measureText(line).width;
    const left = look.align === "left" ? cx : look.align === "right" ? cx - lw : cx - lw / 2;
    const y0 = top + li * lineH - lineH / 2 - (li === 0 ? pad : 0);
    const y1 = top + li * lineH + lineH / 2 + (li === lines.length - 1 ? pad : 0);
    const gs = letters(line);
    let prefix = "";
    let x0 = left;
    gs.forEach((g, gi) => {
      prefix += g;
      const x1 = left + ctx.measureText(prefix).width;
      const p = Math.min(1, Math.max(0, (lettersAt.t - k * lettersAt.stagger) / LETTER_SECS));
      k += 1;
      const sx = Math.max(0, gi === 0 ? x0 - pad : x0);
      const ex = Math.min(width, gi === gs.length - 1 ? x1 + pad : x1);
      if (p > 0 && ex > sx) {
        const e = easeOut(p);
        ctx.globalAlpha = e;
        const sy = Math.max(0, y0);
        const h = Math.min(height, y1) - sy;
        if (h > 0) ctx.drawImage(full, sx, sy, ex - sx, h, sx, sy + (1 - e) * px * 0.35, ex - sx, h);
      }
      x0 = x1;
    });
  });
  ctx.globalAlpha = 1;
}

const hasParticles = (style: TitleStyle) => !!style.particles && style.particles !== "none";

/** Particles, then the shape: everything under the text. */
function drawBehind(ctx: CanvasRenderingContext2D, style: TitleStyle, width: number, height: number): void {
  if (hasParticles(style)) drawParticles(ctx, style.particles!, style.particleCount ?? 120, style.particleColor ?? "", style.particlesAt ?? 0, width, height);
  drawShape(ctx, style, width, height);
  drawVisual(ctx, style, width, height);
}

/**
 * A title on an arc, wave or ring: one line (line breaks become spaces),
 * each letter drawn turned to the curve. Letter-by-letter animation fades
 * and lifts each letter in place; word and karaoke captions show whole.
 */
function drawOnPath(ctx: CanvasRenderingContext2D, style: TitleStyle, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
  drawBehind(ctx, style, width, height);
  const text = style.text.replace(/\s*\n\s*/g, " ");
  ctx.font = titleFont(style, height);
  const look = titleLook(style);
  const px = Math.max(1, (style.size * height) / 1080);
  const gs = letters(text);
  let prefix = "";
  const widths = gs.map((g) => ctx.measureText((prefix += g)).width);
  const length = widths.at(-1) ?? 0;
  const spots = placeOnPath(style.path ?? "none", style.bend ?? 0, (style.x / 1000) * width, (style.y / 1000) * height, px, length, look.align, letterCentres(widths));
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const s = style.backdrop ? 0 : shadowOf(style) / 100;
  let fill: string | CanvasGradient = style.color;
  if (style.color2) {
    // Top to bottom of each letter, in the letter's own turn.
    const g = ctx.createLinearGradient(0, -px * 0.6, 0, px * 0.6);
    g.addColorStop(0, style.color);
    g.addColorStop(1, style.color2);
    fill = g;
  }
  gs.forEach((g, i) => {
    const at = spots[i]!;
    const p = style.lettersAt ? Math.min(1, Math.max(0, (style.lettersAt.t - i * style.lettersAt.stagger) / LETTER_SECS)) : 1;
    if (p <= 0 || !g.trim()) return;
    const e = easeOut(p);
    ctx.save();
    ctx.globalAlpha = e;
    ctx.translate(at.x, at.y);
    ctx.rotate(at.rot);
    ctx.translate(0, (1 - e) * px * 0.35);
    if (s > 0) {
      ctx.shadowColor = `rgba(0,0,0,${s})`;
      ctx.shadowBlur = px * 0.12 * (s / 0.6);
      ctx.shadowOffsetY = px * 0.04 * (s / 0.6);
    }
    if (look.outline > 0) {
      ctx.lineWidth = ((look.outline * height) / 1080) * 2;
      ctx.lineJoin = "round";
      ctx.strokeStyle = style.outlineColor ?? "rgba(0,0,0,0.9)";
      ctx.strokeText(g, 0, 0);
      ctx.shadowColor = "transparent";
    }
    glowPasses(ctx, style, px, () => ctx.fillText(g, 0, 0));
    ctx.fillStyle = fill;
    ctx.fillText(g, 0, 0);
    ctx.restore();
  });
}

export function drawTitle(ctx: CanvasRenderingContext2D, style: TitleStyle, width: number, height: number): void {
  if (style.path && style.path !== "none") return drawOnPath(ctx, style, width, height);
  if (style.lettersAt) return drawLetters(ctx, style, width, height);
  ctx.clearRect(0, 0, width, height);
  drawBehind(ctx, style, width, height);
  if ((hasShape(style) || hasParticles(style) || hasVisual(style)) && !style.text.trim()) return;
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
  } else if (shadowOf(style) > 0) {
    // A soft shadow keeps plain text readable on bright footage.
    const s = shadowOf(style) / 100;
    ctx.shadowColor = `rgba(0,0,0,${s})`;
    ctx.shadowBlur = px * 0.12 * (s / 0.6);
    ctx.shadowOffsetY = px * 0.04 * (s / 0.6);
  }
  if (style.markerAt !== undefined && style.markerAt > 0) {
    const widths = lines.map((l) => ctx.measureText(l).width);
    ctx.save();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = MARKER_COLOR;
    for (const r of markerRects(widths, style.markerAt, cx, top, lineH, px, look.align)) {
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, px * 0.08);
      ctx.fill();
    }
    ctx.restore();
  }
  if (look.outline > 0) {
    // Outline under the fill, so the letters keep their full shape.
    ctx.lineWidth = ((look.outline * height) / 1080) * 2;
    ctx.lineJoin = "round";
    ctx.strokeStyle = style.outlineColor ?? "rgba(0,0,0,0.9)";
    if (style.wordsShown === undefined) lines.forEach((l, i) => ctx.strokeText(l, cx, top + i * lineH));
    else eachWord(ctx, lines, cx, top, lineH, look.align, (word, x, y, i) => i < style.wordsShown! && ctx.strokeText(word, x, y));
    ctx.shadowColor = "transparent";
  }
  let fill: string | CanvasGradient = style.color;
  if (style.color2) {
    // Top to bottom across the whole block of lines.
    const g = ctx.createLinearGradient(0, top - px * 0.6, 0, top + lineH * (lines.length - 1) + px * 0.6);
    g.addColorStop(0, style.color);
    g.addColorStop(1, style.color2);
    fill = g;
  }
  glowPasses(ctx, style, px, () => {
    if (style.wordsShown === undefined) lines.forEach((l, i) => ctx.fillText(l, cx, top + i * lineH));
    else eachWord(ctx, lines, cx, top, lineH, look.align, (word, x, y, i) => i < style.wordsShown! && ctx.fillText(word, x, y));
  });
  ctx.fillStyle = fill;
  if (style.wordsShown === undefined && style.activeWord === undefined) {
    lines.forEach((l, i) => ctx.fillText(l, cx, top + i * lineH));
  } else {
    const shown = style.wordsShown ?? Infinity;
    const active = style.activeWord ?? -1;
    eachWord(ctx, lines, cx, top, lineH, look.align, (word, x, y, i) => {
      if (i >= shown) return;
      ctx.fillStyle = i === active ? KARAOKE_COLOR : fill;
      ctx.fillText(word, x, y);
    });
  }
  ctx.shadowColor = "transparent";
}

/** Highlighter colour: brand amber, a little see-through. */
export const MARKER_COLOR = "rgba(240,166,58,0.85)";

/**
 * Where the highlighter is drawn when it has swept `p` (0..1) of the text:
 * lines are covered one after another, left to right, each a band over the
 * lower part of the letters, a little wider than the line.
 */
export function markerRects(
  widths: readonly number[],
  p: number,
  cx: number,
  top: number,
  lineH: number,
  px: number,
  align: CanvasTextAlign,
): { x: number; y: number; w: number; h: number }[] {
  const pad = px * 0.12;
  const full = widths.map((w) => w + pad * 2);
  const total = full.reduce((a, b) => a + b, 0);
  let left = Math.min(1, Math.max(0, p)) * total;
  const out: { x: number; y: number; w: number; h: number }[] = [];
  widths.forEach((w, i) => {
    if (left <= 0 || w <= 0) return;
    const run = Math.min(full[i]!, left);
    left -= full[i]!;
    const start = (align === "left" ? cx : align === "right" ? cx - w : cx - w / 2) - pad;
    out.push({ x: start, y: top + i * lineH - px * 0.2, w: run, h: px * 0.5 });
  });
  return out;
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
