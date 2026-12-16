import { create } from "zustand";
import type { Layer } from "../player/compositor";

/**
 * Before / after on the Color page: left of the line shows the picture as
 * shot (no grade, curves, LUT, qualifier or effects), right of it the
 * finished look. Viewer only; export never sees it.
 */
export const useBeforeAfter = create<{ at: number | null; set: (at: number | null) => void }>((set) => ({
  at: null,
  set: (at) => set({ at: at === null ? null : Math.min(1, Math.max(0, at)) }),
}));

/** Whether a layer has a look to compare against. */
export function hasLook(l: Pick<Layer, "grade" | "curves" | "lut" | "qualifier" | "effects">): boolean {
  return !!(l.grade || l.curves || (l.lut && l.lut.mix > 0) || l.qualifier || l.effects);
}

/**
 * The layers with an ungraded copy over each graded picture, kept to the
 * part left of `at` (0..1 of the picture's width). Adjustment layers, and
 * pictures with their own mask, are left as they are.
 */
export function beforeAfterLayers(layers: readonly Layer[], at: number): Layer[] {
  const out: Layer[] = [];
  const split = Math.min(1, Math.max(0, at));
  for (const l of layers) {
    out.push(l);
    if (split <= 0 || l.adjust || l.mask || !hasLook(l)) continue;
    out.push({
      ...l,
      grade: undefined,
      curves: undefined,
      lut: undefined,
      qualifier: undefined,
      highlight: undefined,
      effects: undefined,
      mask: { shape: "rect", x: Math.round(split * 500), y: 500, width: Math.round(split * 1000), height: 1000, feather: 0, invert: false },
    });
  }
  return out;
}
