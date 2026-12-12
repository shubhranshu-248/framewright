import type { TitlePath } from "@framewright/engine-wasm";

/**
 * Text on a path (8.10): each letter is placed along a curve through the
 * title's position, turned to follow it. Distances are along the curve, so
 * letters keep their spacing however much it bends.
 */

export interface Placed {
  x: number;
  y: number;
  /** Radians, clockwise. */
  rot: number;
}

/**
 * Where letters centred at `at` (distances along the text from where the
 * line starts) sit on `path`, for a line `length` long anchored at (cx, cy)
 * with `align` (centre: the middle of the text at the anchor). `px` is the
 * text size; `bend` -100..100.
 */
export function placeOnPath(path: TitlePath, bend: number, cx: number, cy: number, px: number, length: number, align: CanvasTextAlign, at: readonly number[]): Placed[] {
  const start = align === "left" ? 0 : align === "right" ? -length : -length / 2;
  const b = Math.max(-100, Math.min(100, bend)) / 100;
  return at.map((d) => {
    const s = start + d;
    if (path === "arc" && Math.abs(b) > 1e-3) {
      // The text covers up to half a circle at full bend, and the curve is
      // centred up and down on the anchor so it stays where it was put.
      const r = Math.max(length, px) / (Math.abs(b) * Math.PI);
      const phi = s / r;
      const reach = Math.min(Math.PI / 2, Math.max(Math.abs(start), Math.abs(start + length)) / r);
      const half = (r * (1 - Math.cos(reach))) / 2;
      return b > 0
        ? { x: cx + r * Math.sin(phi), y: cy - half + r - r * Math.cos(phi), rot: phi }
        : { x: cx + r * Math.sin(phi), y: cy + half - r + r * Math.cos(phi), rot: -phi };
    }
    if (path === "wave" && Math.abs(b) > 1e-3) {
      const amp = b * px * 0.6;
      const wave = Math.max(px * 4, length / 1.5);
      const k = (2 * Math.PI) / wave;
      return { x: cx + s, y: cy - amp * Math.sin(k * s), rot: Math.atan(-amp * k * Math.cos(k * s)) };
    }
    if (path === "circle") {
      // Round a ring centred on the anchor, starting at the top; bend turns it.
      const r = Math.max(px * 1.2, (length * 1.15) / (2 * Math.PI));
      const phi = s / r + b * Math.PI;
      return { x: cx + r * Math.sin(phi), y: cy - r * Math.cos(phi), rot: phi };
    }
    return { x: cx + s, y: cy, rot: 0 };
  });
}

/** Distances to each letter's centre along the text, from the widths of the text up to each letter. */
export function letterCentres(prefixWidths: readonly number[]): number[] {
  return prefixWidths.map((w, i) => ((i === 0 ? 0 : prefixWidths[i - 1]!) + w) / 2);
}
