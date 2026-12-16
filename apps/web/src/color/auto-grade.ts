import { GRADE_RANGE, NEUTRAL_GRADE, type Grade } from "@framewright/engine-wasm";
import { gradeLinear } from "../player/compositor";

/**
 * Auto colour and shot matching (no model): a few thousand pixels of a frame
 * are measured in linear light (brightness percentiles in stops, colour cast
 * of the mid-tones, saturation), and exposure, contrast, white balance and
 * saturation are fitted so the graded pixels hit a target: a neutral,
 * well-exposed look for Auto, or another clip's graded look for Match. The
 * fit runs the same maths as the shader (gradeLinear), so what is measured is
 * what will be seen. The clip's other settings (wheels, lift/gamma/gain) are
 * kept.
 */

export type Rgb = readonly [number, number, number];

export interface LookStats {
  /** Luma percentiles, log2 (stops). */
  p10: number;
  p50: number;
  p90: number;
  /** Mid-tone colour cast: log2(R/G) and log2(B/G) of the summed mid-tone pixels. */
  rg: number;
  bg: number;
  /** Mean saturation (chroma over luma) of the mid-tones. */
  sat: number;
  /** Saturation of the pixels the cast is read from: high means nothing in the frame is grey. */
  greySat: number;
}

/** sRGB (0..255) to linear light. */
export function toLinear(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Brightest a bar pixel can be (0..255 per channel). */
const BAR_MAX = 24;

/**
 * The part of a `w` x `h` RGBA frame inside black bars that are part of the
 * picture itself (a letterboxed or pillarboxed file): whole rows or columns
 * at the edges whose pixels are all near black, up to 40% of each side.
 * Returns [left, top, right, bottom), the whole frame when there are none.
 */
export function insideBars(rgba: Uint8ClampedArray, w: number, h: number): [number, number, number, number] {
  const dark = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return rgba[i + 3]! < 128 || Math.max(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!) <= BAR_MAX;
  };
  const row = (y: number) => {
    for (let x = 0; x < w; x++) if (!dark(x, y)) return false;
    return true;
  };
  const col = (x: number, top: number, bottom: number) => {
    for (let y = top; y < bottom; y++) if (!dark(x, y)) return false;
    return true;
  };
  let top = 0;
  let bottom = h;
  while (top < h * 0.4 && row(top)) top++;
  while (h - bottom < h * 0.4 && bottom > top + 1 && row(bottom - 1)) bottom--;
  let left = 0;
  let right = w;
  while (left < w * 0.4 && col(left, top, bottom)) left++;
  while (w - right < w * 0.4 && right > left + 1 && col(right - 1, top, bottom)) right--;
  // A frame that is all dark (a fade to black) has no bars, only a dark picture.
  if (top >= h * 0.4 || left >= w * 0.4) return [0, 0, w, h];
  return [left, top, right, bottom];
}

/**
 * Up to `max` pixels of RGBA bytes, as linear RGB (evenly spread). With the
 * frame's width, black bars that are part of the picture are left out, so
 * they don't read as shadows.
 */
export function samplesOf(rgba: Uint8ClampedArray, max = 4000, width?: number): Rgb[] {
  const n = rgba.length / 4;
  const w = width && width > 0 ? width : n;
  const h = Math.floor(n / w);
  const [x0, y0, x1, y1] = width ? insideBars(rgba, w, h) : [0, 0, n, 1];
  const area = (x1 - x0) * (y1 - y0);
  const step = Math.max(1, Math.floor(area / max));
  const out: Rgb[] = [];
  for (let k = 0; k < area; k += step) {
    const i = (y0 + Math.floor(k / (x1 - x0))) * w + x0 + (k % (x1 - x0));
    if (rgba[i * 4 + 3]! < 128) continue;
    out.push([toLinear(rgba[i * 4]!), toLinear(rgba[i * 4 + 1]!), toLinear(rgba[i * 4 + 2]!)]);
  }
  return out;
}

const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const EPS = 1e-4;

export function statsOf(px: readonly Rgb[]): LookStats {
  const logs = px.map((c) => Math.log2(Math.max(EPS, luma(c)))).sort((a, b) => a - b);
  const at = (q: number) => logs[Math.min(logs.length - 1, Math.max(0, Math.round(q * (logs.length - 1))))] ?? Math.log2(0.18);
  const p10 = at(0.1);
  const p50 = at(0.5);
  const p90 = at(0.9);
  // Colour cast from the least saturated fifth of the mid-tones (what should be grey), and mean
  // saturation over all mid-tones. Away from crushed shadows and clipped highlights, where casts read reliably.
  const mids: { c: Rgb; y: number; s: number }[] = [];
  for (const c of px) {
    const y = luma(c);
    const ly = Math.log2(Math.max(EPS, y));
    if (ly < p10 || ly > p90 || Math.max(c[0], c[1], c[2]) > 0.95) continue;
    mids.push({ c, y, s: (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])) / Math.max(EPS, y) });
  }
  const sat = mids.length ? mids.reduce((a, m) => a + m.s, 0) / mids.length : 0;
  const greys = [...mids].sort((a, b) => a.s - b.s).slice(0, Math.max(1, Math.ceil(mids.length / 5)));
  let r = 0;
  let g = 0;
  let b = 0;
  for (const m of greys) {
    r += m.c[0];
    g += m.c[1];
    b += m.c[2];
  }
  const greySat = greys.length ? greys.reduce((a, m) => a + m.s, 0) / greys.length : Infinity;
  return {
    p10,
    p50,
    p90,
    rg: Math.log2(Math.max(EPS, r) / Math.max(EPS, g)),
    bg: Math.log2(Math.max(EPS, b) / Math.max(EPS, g)),
    sat,
    greySat,
  };
}

/**
 * What Auto aims for from a frame's own stats: mid-grey brought halfway
 * towards 18% (a night scene stays darker than noon), a spread of about four
 * and a half stops between the 10th and 90th percentiles, no mid-tone cast,
 * and the saturation it has.
 */
/** The band of middle brightness (log2 linear luma) Auto leaves alone. */
export const AUTO_MID = [Math.log2(0.1), Math.log2(0.3)] as const;

export function autoTarget(s: LookStats): LookStats {
  // Middle brightness only moves when it is outside a comfortable band
  // (linear 0.10 to 0.30), and then to the band's edge: a snowy or night
  // scene is meant to look bright or dark, just not badly exposed.
  const p50 = Math.min(AUTO_MID[1], Math.max(AUTO_MID[0], s.p50));
  const spread = s.p90 - s.p10;
  const want = spread + 0.4 * (4.5 - spread);
  // Only take out a cast when the frame has something close to grey to read it from (a field of
  // grass or a blue sky has nothing grey, and its colour is not a cast).
  const neutral = s.greySat < GREY_SAT;
  return { p10: p50 - want / 2, p50, p90: p50 + want / 2, rg: neutral ? 0 : s.rg, bg: neutral ? 0 : s.bg, sat: s.sat, greySat: s.greySat };
}

/** Above this mean saturation, the least saturated pixels are not grey and say nothing about a cast. */
export const GREY_SAT = 0.6;

function toneLoss(a: LookStats, t: LookStats): number {
  const spreadA = a.p90 - a.p10;
  const spreadT = t.p90 - t.p10;
  return (a.p50 - t.p50) ** 2 + 0.5 * (spreadA - spreadT) ** 2 + 0.5 * (a.sat - t.sat) ** 2;
}

function castLoss(a: LookStats, t: LookStats): number {
  return (a.rg - t.rg) ** 2 + (a.bg - t.bg) ** 2;
}

/** How far each fitted setting may move from neutral (gentler than the sliders allow). */
const LIMITS = { exposure: [-2500, 2500], contrast: [800, 1300], temperature: [-700, 700], tint: [-700, 700], saturation: [500, 1600] } as const;
export type Fitted = keyof typeof LIMITS;
/** Auto leaves saturation alone; Match fits it too. */
export const AUTO_KEYS: readonly Fitted[] = ["exposure", "temperature", "tint", "contrast"];
export const MATCH_KEYS: readonly Fitted[] = ["exposure", "temperature", "tint", "contrast", "saturation"];

/** What Auto fits on a frame: white balance only when the frame has something grey to read a cast from. */
export function autoKeys(s: LookStats): readonly Fitted[] {
  return s.greySat < GREY_SAT ? AUTO_KEYS : ["exposure", "contrast"];
}

/** Exposure, contrast, white balance and saturation that bring `px` to `target`, on top of `base`'s other settings. */
export function fitGrade(px: readonly Rgb[], target: LookStats, base: Grade = NEUTRAL_GRADE, keys: readonly Fitted[] = MATCH_KEYS): Grade {
  const pick = px.length > 1500 ? px.filter((_, i) => i % Math.ceil(px.length / 1500) === 0) : px;
  let g: Grade = { ...base, exposure: 0, contrast: 1000, temperature: 0, tint: 0, saturation: keys.includes("saturation") ? 1000 : base.saturation };
  const stats = (x: Grade) => statsOf(pick.map((c) => gradeLinear(c, x)));
  // White balance and tone are fitted in turns, each against its own error,
  // so a brightness change cannot be "paid for" with a colour shift.
  const wb = keys.filter((k) => k === "temperature" || k === "tint");
  const tone = keys.filter((k) => k !== "temperature" && k !== "tint");
  const descend = (ks: readonly Fitted[], cost: (s: LookStats) => number) => {
    let best = cost(stats(g));
    for (const stepScale of [400, 160, 60, 20, 8]) {
      for (let round = 0; round < 4; round++) {
        let moved = false;
        for (const k of ks) {
          for (const dir of [1, -1]) {
            const step = k === "exposure" ? stepScale * 2 : stepScale;
            const [lo, hi] = LIMITS[k];
            const range = GRADE_RANGE[k];
            const v = Math.min(hi, range[1], Math.max(lo, range[0], g[k] + dir * step));
            if (v === g[k]) continue;
            const tryG = { ...g, [k]: v };
            const c = cost(stats(tryG));
            if (c < best - 1e-9) {
              best = c;
              g = tryG;
              moved = true;
            }
          }
        }
        if (!moved) break;
      }
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    if (wb.length) descend(wb, (s) => castLoss(s, target));
    if (tone.length) descend(tone, (s) => toneLoss(s, target));
  }
  for (const k of keys) g = { ...g, [k]: Math.round(g[k]) };
  return g;
}
