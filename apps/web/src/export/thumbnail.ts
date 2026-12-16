/**
 * Thumbnail maker (8.9): a frame of the edit, cropped to the platform's
 * shape, with an optional "pop" and a bold headline.
 */

import { EMOJI_FONTS } from "../player/emoji";

export type ThumbShape = "youtube" | "vertical" | "square";

export const THUMB_SIZES: Record<ThumbShape, { width: number; height: number; label: string }> = {
  youtube: { width: 1280, height: 720, label: "YouTube 1280×720" },
  vertical: { width: 1080, height: 1920, label: "Shorts / Reels cover 1080×1920" },
  square: { width: 1080, height: 1080, label: "Square 1080×1080" },
};

/** YouTube refuses custom thumbnails over 2 MB. */
export const THUMB_MAX_BYTES = 2 * 1024 * 1024;

export type HeadlinePlace = "bottom" | "top" | "left";
export type HeadlineColour = "paper" | "amber" | "yellow";

export const HEADLINE_COLOURS: Record<HeadlineColour, string> = {
  paper: "#E6E8EB",
  amber: "#F0A63A",
  yellow: "#FFE14D",
};

export interface ThumbOptions {
  shape: ThumbShape;
  headline: string;
  place: HeadlinePlace;
  colour: HeadlineColour;
  /** Brighter, richer colour and darker edges. */
  pop: boolean;
}

export const DEFAULT_THUMB: ThumbOptions = { shape: "youtube", headline: "", place: "bottom", colour: "paper", pop: true };

/** Source rectangle that fills `dst` without stretching (centre crop). */
export function coverRect(srcW: number, srcH: number, dstW: number, dstH: number): { x: number; y: number; w: number; h: number } {
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const w = dstW / scale;
  const h = dstH / scale;
  return { x: (srcW - w) / 2, y: (srcH - h) / 2, w, h };
}

/**
 * Break a headline into at most `maxLines` lines at the largest font size
 * (from `maxSize` down to `minSize`) where every line fits `maxWidth`.
 * `measure(text, size)` gives a line's width. Text is upper-cased, as
 * thumbnails are read at a glance.
 */
export function fitHeadline(
  text: string,
  measure: (line: string, size: number) => number,
  maxWidth: number,
  o: { maxLines?: number; maxSize?: number; minSize?: number } = {},
): { lines: string[]; size: number } {
  const words = text.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { lines: [], size: 0 };
  const maxLines = o.maxLines ?? 3;
  const maxSize = o.maxSize ?? 160;
  const minSize = o.minSize ?? 28;
  for (let size = maxSize; size >= minSize; size -= 4) {
    const lines = wrap(words, (l) => measure(l, size) <= maxWidth);
    if (lines && lines.length <= maxLines) return { lines, size };
  }
  // Too long even at the smallest size: keep the smallest and let lines run on.
  const lines = wrap(words, (l) => measure(l, minSize) <= maxWidth, true) ?? [words.join(" ")];
  return { lines: lines.slice(0, maxLines), size: minSize };
}

/** Greedy word wrap; null when a single word does not fit (unless `force`). */
function wrap(words: string[], fits: (line: string) => boolean, force = false): string[] | null {
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (fits(next)) line = next;
    else if (!line) {
      if (!force) return null;
      lines.push(w);
    } else {
      lines.push(line);
      if (!fits(w) && !force) return null;
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * How good a frame is as a thumbnail, from its RGBA pixels: sharp detail,
 * colourfulness and a sensible exposure. Higher is better; only useful
 * for comparing frames of the same size.
 */
export function frameScore(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): number {
  let sumL = 0;
  let edges = 0;
  let rgSum = 0;
  let rgSq = 0;
  let ybSum = 0;
  let ybSq = 0;
  const n = width * height;
  if (!n) return 0;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4]!;
    const g = rgba[i * 4 + 1]!;
    const b = rgba[i * 4 + 2]!;
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    lum[i] = l;
    sumL += l;
    const rg = r - g;
    const yb = (r + g) / 2 - b;
    rgSum += rg;
    rgSq += rg * rg;
    ybSum += yb;
    ybSq += yb * yb;
  }
  for (let y = 1; y < height; y++)
    for (let x = 1; x < width; x++) {
      const i = y * width + x;
      edges += Math.abs(lum[i]! - lum[i - 1]!) + Math.abs(lum[i]! - lum[i - width]!);
    }
  const mean = sumL / n;
  const sharp = edges / n; // ~0 for flat frames
  const sd = (s: number, sq: number) => Math.sqrt(Math.max(0, sq / n - (s / n) ** 2));
  const colourful = (Math.hypot(sd(rgSum, rgSq), sd(ybSum, ybSq)) + 0.3 * Math.hypot(rgSum / n, ybSum / n)) / 255;
  const exposure = 1 - Math.min(1, Math.abs(mean - 0.45) / 0.45);
  return sharp * 4 + colourful + exposure * 0.5;
}

/** Evenly spread times to try for the best frame, away from the very ends. */
export function candidateTimes(duration: number, count = 8): number[] {
  if (duration <= 0) return [];
  return Array.from({ length: count }, (_, i) => (duration * (i + 0.5)) / count);
}

/** Draw the finished thumbnail. `ctx` is the target, already sized. */
export function drawThumbnail(ctx: CanvasRenderingContext2D, frame: CanvasImageSource & { width: number; height: number }, o: ThumbOptions): void {
  const { width: W, height: H } = ctx.canvas;
  const r = coverRect(frame.width, frame.height, W, H);
  ctx.save();
  ctx.filter = o.pop ? "saturate(1.25) contrast(1.08) brightness(1.04)" : "none";
  ctx.drawImage(frame, r.x, r.y, r.w, r.h, 0, 0, W, H);
  ctx.restore();
  if (o.pop) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) / 2);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.45)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (!o.headline.trim()) return;
  const pad = Math.round(Math.min(W, H) * 0.06);
  const boxW = o.place === "left" ? W * 0.55 - pad : W - pad * 2;
  const font = (size: number) => `800 ${size}px "Space Grotesk", "Noto Sans Devanagari", system-ui, ${EMOJI_FONTS}, sans-serif`;
  const measure = (line: string, size: number) => {
    ctx.font = font(size);
    return ctx.measureText(line).width;
  };
  const maxSize = Math.round(Math.min(W, H) * 0.2);
  const { lines, size } = fitHeadline(o.headline, measure, boxW, { maxLines: o.place === "left" ? 4 : 3, maxSize, minSize: Math.round(maxSize / 4) });
  const lineH = size * 1.05;
  const blockH = lineH * lines.length;
  const top = o.place === "top" ? pad : o.place === "left" ? (H - blockH) / 2 : H - pad - blockH;
  // A soft dark band behind the words so they read on any picture.
  const band = ctx.createLinearGradient(0, o.place === "top" ? 0 : H, 0, o.place === "top" ? top + blockH + pad : top - pad);
  if (o.place !== "left") {
    band.addColorStop(0, "rgba(0,0,0,0.6)");
    band.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = band;
    ctx.fillRect(0, o.place === "top" ? 0 : top - pad, W, blockH + pad * 2);
  } else {
    const side = ctx.createLinearGradient(0, 0, W * 0.65, 0);
    side.addColorStop(0, "rgba(0,0,0,0.6)");
    side.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = side;
    ctx.fillRect(0, 0, W * 0.65, H);
  }
  ctx.font = font(size);
  ctx.textBaseline = "top";
  ctx.textAlign = o.place === "left" ? "left" : "center";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(4, size * 0.12);
  ctx.strokeStyle = "#16181B";
  ctx.fillStyle = HEADLINE_COLOURS[o.colour];
  const x = o.place === "left" ? pad : W / 2;
  lines.forEach((line, i) => {
    const y = top + i * lineH;
    ctx.strokeText(line, x, y);
    ctx.fillText(line, x, y);
  });
}
