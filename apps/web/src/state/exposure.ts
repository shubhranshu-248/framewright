import { create } from "zustand";

/**
 * Exposure warnings (zebras): stripes over the parts of the program picture
 * that are blown out (a channel at full) or crushed to black, so a grade can
 * be pulled back before detail is lost. Shown on the Color page viewer.
 */

/** A channel at or above this (of 255) has lost its detail. */
export const OVER = 250;
/** Luma at or below this (of 255) is crushed to black. */
export const UNDER = 5;

export const useExposure = create<{ on: boolean; toggle: () => void; set: (on: boolean) => void }>((set) => ({
  on: false,
  toggle: () => set((s) => ({ on: !s.on })),
  set: (on) => set({ on }),
}));

export interface ExposureMap {
  /** Per pixel: 0 fine, 1 blown out, 2 crushed. */
  mask: Uint8Array;
  /** Share of the picture blown out and crushed, 0..1. */
  over: number;
  under: number;
}

/** Which pixels of an RGBA frame are blown out or crushed. */
export function exposureMap(px: Uint8ClampedArray, w: number, h: number, over = OVER, under = UNDER): ExposureMap {
  const n = w * h;
  const mask = new Uint8Array(n);
  let o = 0;
  let u = 0;
  for (let i = 0; i < n; i++) {
    const r = px[i * 4]!;
    const g = px[i * 4 + 1]!;
    const b = px[i * 4 + 2]!;
    if (r >= over || g >= over || b >= over) {
      mask[i] = 1;
      o++;
    } else if (0.2126 * r + 0.7152 * g + 0.0722 * b <= under) {
      mask[i] = 2;
      u++;
    }
  }
  return { mask, over: n ? o / n : 0, under: n ? u / n : 0 };
}

/** Diagonal stripes, `period` pixels apart, that drift with `phase`: true where a stripe is. */
export function onStripe(x: number, y: number, phase: number, period = 6): boolean {
  return (((x + y + phase) % period) + period) % period < period / 2;
}

/**
 * The warning picture: red stripes on what is blown out, blue on what is
 * crushed, clear elsewhere. RGBA, the mask's size.
 */
export function paintExposure(m: ExposureMap, w: number, h: number, phase = 0): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const k = m.mask[i];
      if (!k || !onStripe(x, y, phase)) continue;
      const o = i * 4;
      if (k === 1) {
        out[o] = 255;
        out[o + 1] = 40;
        out[o + 2] = 60;
      } else {
        out[o] = 40;
        out[o + 1] = 120;
        out[o + 2] = 255;
      }
      out[o + 3] = 200;
    }
  }
  return out;
}

/** "2% blown out · 0% crushed", rounded so tiny amounts still show. */
export function exposureSummary(m: Pick<ExposureMap, "over" | "under">): string {
  const pct = (v: number) => (v === 0 ? "0%" : v < 0.01 ? "under 1%" : `${Math.round(v * 100)}%`);
  return `${pct(m.over)} blown out · ${pct(m.under)} crushed`;
}
