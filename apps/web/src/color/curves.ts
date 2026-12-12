import type { ClipCurves, ClipQualifier, CurvePoint } from "@framewright/engine-wasm";
import type { LutData } from "../player/luts";
import { applyQualifier } from "./qualifier";

/** Points the editor starts a curve from: the straight line's two ends. */
export const STRAIGHT: CurvePoint[] = [
  [0, 0],
  [1000, 1000],
];

export const isStraight = (c: readonly CurvePoint[] | undefined): boolean => !c || c.length === 0;

export function curvesIdentity(c: ClipCurves | undefined): boolean {
  return !c || (isStraight(c.master) && isStraight(c.red) && isStraight(c.green) && isStraight(c.blue));
}

/**
 * A smooth curve through `points` (thousandths) that never overshoots
 * between them (monotone cubic, Fritsch–Carlson); flat beyond the ends.
 * Returns a function from 0..1 to 0..1.
 */
export function curveFn(points: readonly CurvePoint[] | undefined): (x: number) => number {
  if (!points || points.length < 2) return (x) => x;
  const xs = points.map((p) => p[0] / 1000);
  const ys = points.map((p) => p[1] / 1000);
  const n = xs.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1]! - ys[i]!) / (xs[i + 1]! - xs[i]!));
  const m: number[] = [d[0]!];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2);
  m.push(d[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i]!;
      m[i + 1] = t * b * d[i]!;
    }
  }
  return (x) => {
    if (x <= xs[0]!) return clamp01(ys[0]!);
    if (x >= xs[n - 1]!) return clamp01(ys[n - 1]!);
    let i = 0;
    while (x > xs[i + 1]!) i++;
    const h = xs[i + 1]! - xs[i]!;
    const t = (x - xs[i]!) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * ys[i]! + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * ys[i + 1]! + (t3 - t2) * h * m[i + 1]!;
    return clamp01(y);
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** One display-coded colour through the curves: each channel's own curve, then the master. */
export function applyCurves(rgb: readonly [number, number, number], c: ClipCurves): [number, number, number] {
  const master = curveFn(c.master);
  const ch = [curveFn(c.red), curveFn(c.green), curveFn(c.blue)];
  return [master(ch[0]!(rgb[0])), master(ch[1]!(rgb[1])), master(ch[2]!(rgb[2]))];
}

/** Trilinear lookup in a LUT (values 0..65535, red fastest). */
function sample(lut: LutData, rgb: readonly number[]): [number, number, number] {
  const n = lut.size;
  const f = rgb.map((v) => clamp01(v) * (n - 1));
  const i0 = f.map((v) => Math.min(n - 2, Math.floor(v)));
  const t = f.map((v, k) => v - i0[k]!);
  const out: [number, number, number] = [0, 0, 0];
  for (let corner = 0; corner < 8; corner++) {
    const dr = corner & 1;
    const dg = (corner >> 1) & 1;
    const db = (corner >> 2) & 1;
    const w = (dr ? t[0]! : 1 - t[0]!) * (dg ? t[1]! : 1 - t[1]!) * (db ? t[2]! : 1 - t[2]!);
    if (w === 0) continue;
    const idx = (i0[0]! + dr + n * (i0[1]! + dg) + n * n * (i0[2]! + db)) * 3;
    for (let c = 0; c < 3; c++) out[c] = out[c]! + w * (lut.data[idx + c]! / 65535);
  }
  return out;
}

/** Lattice points per side of a baked curves LUT. */
export const CURVE_LUT_SIZE = 33;

/**
 * Bake curves (and then a LUT at `mix`, if any) into one 3D LUT, so the
 * compositor's existing LUT stage applies both on the GPU.
 */
export function bakeCurves(c: ClipCurves, lut: LutData | null, mix: number, n = CURVE_LUT_SIZE): LutData {
  return bakeLook({ curves: c, lut, mix }, n);
}

/** What one baked LUT holds, applied in this order. */
export interface Look {
  curves?: ClipCurves | undefined;
  qualifier?: ClipQualifier | undefined;
  /** Show the qualifier's selection instead of the finished look (viewer only). */
  highlight?: boolean | undefined;
  lut?: LutData | null | undefined;
  mix?: number | undefined;
}

/** Curves, then the qualifier, then a LUT at its mix, as one 3D LUT. */
export function bakeLook(look: Look, n = CURVE_LUT_SIZE): LutData {
  const data = new Uint16Array(n * n * n * 3);
  const { curves, qualifier, highlight, lut } = look;
  const mix = look.mix ?? 0;
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        let v: [number, number, number] = [r / (n - 1), g / (n - 1), b / (n - 1)];
        if (curves) v = applyCurves(v, curves);
        if (qualifier) v = applyQualifier(v, qualifier, highlight);
        if (lut && mix > 0 && !highlight) {
          const looked = sample(lut, v);
          v = [v[0] + (looked[0] - v[0]) * mix, v[1] + (looked[1] - v[1]) * mix, v[2] + (looked[2] - v[2]) * mix];
        }
        const i = (r + n * g + n * n * b) * 3;
        for (let k = 0; k < 3; k++) data[i + k] = Math.round(clamp01(v[k]!) * 65535);
      }
  return { size: n, data };
}
