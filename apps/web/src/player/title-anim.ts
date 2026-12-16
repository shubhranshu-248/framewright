import type { TitleStyle, Transform } from "@framewright/engine-wasm";
import { IDENTITY_TRANSFORM } from "@framewright/engine-wasm";
import { titleFont } from "./title";

/** Seconds a title takes to come on or go off (shorter on short titles). */
export const ANIM_SECS = 0.5;
/** Seconds per letter when typing on. */
export const TYPE_SECS_PER_LETTER = 0.05;
/** Flicker on: how long the sign stutters before it stays lit. */
export const FLICKER_SECS = 0.7;

/**
 * Whether a flickering title is lit `t` seconds in: off and on in uneven
 * bursts, more on than off as it warms up, then steadily on.
 */
export function flickerOn(t: number): boolean {
  if (t >= FLICKER_SECS) return true;
  if (t < 0) return false;
  const step = Math.floor(t * 30);
  const h = scrambleHash(step, 977);
  return h < 0.25 + 0.7 * (t / FLICKER_SECS);
}

/** Decode: seconds between one letter locking in and the next. */
export const SCRAMBLE_SECS_PER_LETTER = 0.04;
/** Decode: how long random letters show before the first one locks in. */
export const SCRAMBLE_LEAD = 0.3;
/** Decode: random letters change this many times a second. */
const SCRAMBLE_RATE = 20;
const SCRAMBLE_GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+=?";

function scrambleHash(i: number, step: number): number {
  let h = (Math.imul(i + 1, 374761393) + Math.imul(step + 1, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Decode text `tIn` seconds in, over a clip `len` long: letters before the
 * lock point show as they are, the rest as random glyphs that keep changing.
 * Spaces and line breaks stay put so lines keep their shape.
 */
export function scrambleText(text: string, tIn: number, len: number): string {
  const all = letters(text);
  const per = Math.min(SCRAMBLE_SECS_PER_LETTER, Math.max(0, len * 0.6 - SCRAMBLE_LEAD) / Math.max(1, all.length));
  const locked = per <= 0 ? (tIn >= SCRAMBLE_LEAD ? all.length : 0) : Math.floor(Math.max(0, tIn - SCRAMBLE_LEAD) / per);
  if (locked >= all.length) return text;
  const step = Math.floor(Math.max(0, tIn) * SCRAMBLE_RATE);
  return all
    .map((ch, i) => (i < locked || /\s/.test(ch) ? ch : SCRAMBLE_GLYPHS[Math.floor(scrambleHash(i, step) * SCRAMBLE_GLYPHS.length)]!))
    .join("");
}

const easeOut = (x: number) => 1 - (1 - x) ** 3;
/** Overshoots a little past 1 before settling, for "pop". */
const easeOutBack = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

/** Seconds each letter takes to rise and fade in, for "letters". */
export const LETTER_SECS = 0.3;

/** Graphemes (what a reader calls letters, Devanagari clusters included) of a text. */
export function letters(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  return Seg ? Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment) : Array.from(text);
}

/** Words of a caption (runs of non-space), in reading order across lines. */
export function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/**
 * When each word starts, in seconds from the caption's start: paced by
 * word length (longer words take longer to say) over the caption less a
 * short tail, so the last word lands before the caption ends.
 */
export function wordTimes(words: readonly string[], len: number): number[] {
  const weights = words.map((w) => letters(w).length + 1.5);
  const total = weights.reduce((a, b) => a + b, 0);
  const span = Math.max(0, len - Math.min(0.3, len * 0.15));
  let at = 0;
  return weights.map((w) => {
    const t = (at / total) * span;
    at += w;
    return t;
  });
}

/** Real word times when the caption has them (auto captions) for every word, else paced by length. */
export function spokenTimes(style: TitleStyle, len: number): number[] {
  const words = wordsOf(style.text);
  const real = style.words;
  if (real && real.length === words.length && words.length > 0) return real.map(([s]) => s / 1000);
  return wordTimes(words, len);
}

/** Index of the word being spoken `t` seconds into the caption, or -1 before the first. */
export function wordAt(times: readonly number[], t: number): number {
  let i = -1;
  while (i + 1 < times.length && times[i + 1]! <= t) i++;
  return i;
}

/**
 * Rolling credits: where the text's centre is (thousandths of the frame
 * height, from the top) `t` seconds into a clip of `len`. It enters with its
 * first line just below the frame and leaves with its last line just above,
 * at an even speed, however many lines there are; the text is placed, not
 * moved after drawing, so a list taller than the frame is never cut off.
 */
export function rollY(style: Pick<TitleStyle, "text" | "size">, t: number, len: number): number {
  const lines = style.text.split("\n").length;
  const h = (lines * style.size * 1.2) / 1080;
  const start = 1 + h / 2;
  const end = -h / 2;
  const p = len > 0 ? Math.min(1, Math.max(0, t / len)) : 1;
  return Math.round((start + (end - start) * p) * 1000);
}

/** Between the lines of a news ticker, which crawls as one line. */
export const TICKER_JOIN = "   •   ";

let measurer: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null | undefined;
/** Width in pixels of one line of title text at its size (a frame 1080 high), measured when a canvas is at hand. */
export function tickerWidthPx(style: Pick<TitleStyle, "text" | "size">, font?: string): number {
  const text = style.text.split("\n").join(TICKER_JOIN);
  if (measurer === undefined) {
    try {
      measurer = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(8, 8).getContext("2d") : null;
    } catch {
      measurer = null;
    }
  }
  if (measurer && font) {
    measurer.font = font;
    const w = measurer.measureText(text).width;
    if (w > 0) return w;
  }
  // No canvas (tests): an average letter is a little over half the size wide.
  return text.length * style.size * 0.56;
}

/**
 * Left edge (thousandths of the frame width) of a ticker `tIn` seconds into a
 * clip `len` long, in a frame `aspect` wide per unit of height: it enters at
 * the right edge and has just left at the left edge when the clip ends.
 */
export function crawlX(widthPx: number, tIn: number, len: number, aspect: number): number {
  const w = (widthPx / (1080 * aspect)) * 1000;
  const p = len > 0 ? Math.min(1, Math.max(0, tIn / len)) : 1;
  return Math.round(1000 + (-w - 1000) * p);
}

/** A highlighter starts this long after its title, then sweeps for MARKER_SECS. */
export const MARKER_DELAY = 0.15;
export const MARKER_SECS = 0.6;

/** How long a bounce takes to come to rest, seconds. */
export const BOUNCE_SECS = 0.9;

/**
 * Height above its place (thousandths of the frame, y up) of a title
 * dropping in, at progress `p` (0..1): falls from 400, then three bounces,
 * each a third as high, landing at 0.
 */
export function bounceDrop(p: number): number {
  if (p >= 1) return 0;
  // Fall, then bounces of shrinking length (like a ball losing energy).
  const parts = [0.4, 0.3, 0.18, 0.12];
  const heights = [400, 130, 45, 15];
  let start = 0;
  for (let i = 0; i < parts.length; i++) {
    const len = parts[i]!;
    if (p < start + len) {
      const u = (p - start) / len;
      // First part only falls (from the top of an arc); the rest rise and fall.
      return i === 0 ? heights[0]! * (1 - u * u) : heights[i]! * 4 * u * (1 - u);
    }
    start += len;
  }
  return 0;
}

/** Turn (tenths of a degree) and size factor of a wiggling title `t` seconds in. */
export function wiggleAt(t: number): { rotation: number; scale: number } {
  return {
    rotation: Math.round(40 * Math.sin(2 * Math.PI * 1.6 * t) + 15 * Math.sin(2 * Math.PI * 3.7 * t + 1)),
    scale: 1 + 0.04 * Math.sin(2 * Math.PI * 1.1 * t + 0.5),
  };
}

/**
 * How an animated title looks `tIn` seconds after it starts and `tOut`
 * seconds before it ends (clip length `len`): an opacity factor, a transform
 * to use, and the text (shorter while typing on).
 */
export function animateTitle(
  style: TitleStyle,
  transform: Transform | undefined,
  tIn: number,
  tOut: number,
  len: number,
  aspect = 16 / 9,
): { opacity: number; transform: Transform | undefined; style: TitleStyle } {
  const anim = style.animation ?? "none";
  if (anim === "none") return { opacity: 1, transform, style };
  if (anim === "roll") return { opacity: 1, transform, style: { ...style, y: rollY(style, tIn, len) } };
  if (anim === "crawl") {
    const text = style.text.split("\n").join(TICKER_JOIN);
    const x = crawlX(tickerWidthPx(style, titleFont(style, 1080)), tIn, len, aspect);
    return { opacity: 1, transform, style: { ...style, text, align: "left", x } };
  }
  const d = Math.max(1e-3, Math.min(ANIM_SECS, len / 3));
  const fin = Math.min(1, Math.max(0, tIn / d));
  const fout = Math.min(1, Math.max(0, tOut / d));
  const opacity = (anim === "type" ? 1 : easeOut(fin)) * easeOut(fout);
  const base = transform ?? IDENTITY_TRANSFORM;
  if (anim === "rise") {
    // Comes up from a little below, leaves upwards.
    const y = Math.round(-60 * (1 - easeOut(fin)) + 60 * (1 - easeOut(fout)));
    return { opacity, transform: { ...base, y: base.y + y }, style };
  }
  if (anim === "bounce") {
    // Drops in from above and bounces to rest over BOUNCE_SECS; fades out.
    const y = Math.round(bounceDrop(Math.min(1, tIn / Math.min(BOUNCE_SECS, len / 2))));
    return { opacity: easeOut(Math.min(1, tIn / 0.12)) * easeOut(fout), transform: { ...base, y: base.y + y }, style };
  }
  if (anim === "marker") {
    // The text fades in, then a highlighter sweeps behind it, line by line.
    const sweep = Math.min(MARKER_SECS, len / 3);
    const markerAt = Math.min(1, Math.max(0, (tIn - MARKER_DELAY) / Math.max(1e-3, sweep)));
    return { opacity, transform, style: { ...style, markerAt } };
  }
  if (anim === "slide") {
    // Comes in from the left edge, leaves to the right.
    const x = Math.round(-700 * (1 - easeOut(fin)) + 700 * (1 - easeOut(fout)));
    return { opacity, transform: { ...base, x: base.x + x }, style };
  }
  if (anim === "wiggle") {
    // A playful wobble that never stops: a little turn and a breathing size.
    const w = wiggleAt(tIn);
    return { opacity, transform: { ...base, rotation: base.rotation + w.rotation, scale: Math.max(10, Math.round(base.scale * w.scale)) }, style };
  }
  if (anim === "spin") {
    // One full turn while growing in; fades out at the end.
    const e = easeOut(fin);
    return { opacity, transform: { ...base, rotation: base.rotation - Math.round(3600 * (1 - e)), scale: Math.max(10, Math.round(base.scale * (0.2 + 0.8 * e))) }, style };
  }
  if (anim === "zoom") {
    // Starts large and settles to size; fades out at the end.
    const s = 1 + 1.5 * (1 - easeOut(fin));
    return { opacity, transform: { ...base, scale: Math.max(10, Math.round(base.scale * s)) }, style };
  }
  if (anim === "flicker") {
    return { opacity: (flickerOn(tIn) ? 1 : 0.08) * easeOut(fout), transform, style };
  }
  if (anim === "pop") {
    const s = fin < 1 ? 0.6 + 0.4 * easeOutBack(fin) : 0.9 + 0.1 * easeOut(fout);
    return { opacity, transform: { ...base, scale: Math.max(10, Math.round(base.scale * s)) }, style };
  }
  if (anim === "words" || anim === "karaoke") {
    // Captions pace themselves over the whole clip; only the end fades.
    const times = spokenTimes(style, len);
    const i = wordAt(times, tIn);
    const shown = anim === "words" ? { wordsShown: i + 1 } : { activeWord: i };
    return { opacity: easeOut(fout), transform, style: { ...style, ...shown } };
  }
  if (anim === "letters") {
    // Each letter rises and fades in a moment after the one before; spaces count too, so words breathe.
    const n = letters(style.text.replace(/\n/g, "")).length;
    const stagger = Math.min(0.06, (len * 0.5) / Math.max(1, n));
    const done = tIn >= (n - 1) * stagger + LETTER_SECS;
    return { opacity: easeOut(fout), transform, style: done ? style : { ...style, lettersAt: { t: tIn, stagger } } };
  }
  if (anim === "scramble") {
    const text = scrambleText(style.text, tIn, len);
    return { opacity: easeOut(Math.min(1, tIn / 0.1)) * easeOut(fout), transform, style: text === style.text ? style : { ...style, text } };
  }
  if (anim === "type") {
    const all = letters(style.text);
    const typing = Math.min(len * 0.6, all.length * TYPE_SECS_PER_LETTER);
    const n = typing <= 0 ? all.length : Math.min(all.length, Math.floor((tIn / typing) * all.length) + (tIn > 0 ? 1 : 0));
    return { opacity, transform, style: n >= all.length ? style : { ...style, text: all.slice(0, n).join("") } };
  }
  return { opacity, transform, style };
}
