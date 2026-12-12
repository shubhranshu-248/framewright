import type { ClipQualifier } from "@framewright/engine-wasm";

/**
 * HSL qualifier (8.12): picks colours by hue, saturation and brightness on
 * display values and corrects only those. It runs after the curves and
 * before the LUT, baked into the same 3D LUT, so the viewer and exports
 * match.
 */

type RGB = [number, number, number];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Rec. 709 brightness of a display-coded colour. */
export const lumaOf = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

/** Hue in degrees (0..360), saturation and value (0..1). */
export function rgbToHsv(c: readonly number[]): [number, number, number] {
  const [r, g, b] = [c[0]!, c[1]!, c[2]!];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-9) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max > 1e-9 ? d / max : 0, max];
}

export function hsvToRgb(h: number, s: number, v: number): RGB {
  const hh = (((h % 360) + 360) % 360) / 60;
  const c = v * s;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = v - c;
  const i = Math.floor(hh);
  const [r, g, b] = i === 0 ? [c, x, 0] : i === 1 ? [x, c, 0] : i === 2 ? [0, c, x] : i === 3 ? [0, x, c] : i === 4 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m];
}

const smooth = (t: number) => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};

/** 1 inside lo..hi, easing to 0 over `soft` outside it. */
function inRange(x: number, lo: number, hi: number, soft: number): number {
  if (x >= lo && x <= hi) return 1;
  if (soft <= 0) return 0;
  return x < lo ? smooth(1 - (lo - x) / soft) : smooth(1 - (x - hi) / soft);
}

/** How strongly a colour is picked, 0..1. */
export function selection(c: readonly number[], q: ClipQualifier): number {
  const [h, s] = rgbToHsv(c);
  const soft = q.soft / 1000;
  let dh = Math.abs(h - q.hue) % 360;
  if (dh > 180) dh = 360 - dh;
  const wh = inRange(dh, 0, q.hueWidth, soft * 90);
  if (wh === 0) return 0;
  const ws = inRange(s, q.satMin / 1000, q.satMax / 1000, soft * 0.5);
  if (ws === 0) return 0;
  return wh * ws * inRange(lumaOf(c), q.lumaMin / 1000, q.lumaMax / 1000, soft * 0.5);
}

/** The qualifier's correction at full strength: hue turn, saturation, brightness. */
export function correct(c: readonly number[], q: ClipQualifier): RGB {
  const [h, s, v] = rgbToHsv(c);
  const out = hsvToRgb(h + q.hueShift, clamp01(s * (q.sat / 1000)), v);
  const lift = q.luma / 1000;
  return [clamp01(out[0] + lift), clamp01(out[1] + lift), clamp01(out[2] + lift)];
}

/**
 * One colour through the qualifier. With `highlight`, show the selection
 * instead: picked colours as they will look, everything else dim grey.
 */
export function applyQualifier(c: readonly number[], q: ClipQualifier, highlight = false): RGB {
  const w = selection(c, q);
  const fixed = w > 0 ? correct(c, q) : ([c[0]!, c[1]!, c[2]!] as RGB);
  const out: RGB = [0, 0, 0];
  if (highlight) {
    const grey = 0.15 + 0.35 * lumaOf(c);
    for (let k = 0; k < 3; k++) out[k] = grey + (fixed[k]! - grey) * w;
    return out;
  }
  for (let k = 0; k < 3; k++) out[k] = c[k]! + (fixed[k]! - c[k]!) * w;
  return out;
}

/** True when the qualifier changes nothing (no correction set). */
export function qualifierIdle(q: ClipQualifier | null | undefined): boolean {
  return !q || (q.hueShift === 0 && q.sat === 1000 && q.luma === 0);
}

/** Named hue centres for the quick buttons. */
export const HUES: readonly { label: string; hue: number }[] = [
  { label: "Skin", hue: 25 },
  { label: "Sky", hue: 205 },
  { label: "Foliage", hue: 100 },
  { label: "Red", hue: 0 },
  { label: "Yellow", hue: 55 },
  { label: "Magenta", hue: 300 },
];
