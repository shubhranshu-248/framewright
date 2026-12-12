/**
 * Integrated loudness (ITU-R BS.1770-4, LUFS) of a stereo mix, and the gain
 * that brings it to a target. K-weighting is two biquads (a high shelf and
 * a high pass) worked out for the actual sample rate; 400 ms blocks with
 * 75% overlap; an absolute gate at -70 LUFS and a relative gate 10 LU down.
 */

interface Biquad {
  b: [number, number, number];
  a: [number, number, number];
}

export function highShelf(rate: number, fc = 1500, gainDb = 4.0, q = Math.SQRT1_2): Biquad {
  const A = 10 ** (gainDb / 40);
  const w0 = (2 * Math.PI * fc) / rate;
  const alpha = Math.sin(w0) / (2 * q);
  const c = Math.cos(w0);
  const s = 2 * Math.sqrt(A) * alpha;
  return {
    b: [A * (A + 1 + (A - 1) * c + s), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - s)],
    a: [A + 1 - (A - 1) * c + s, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - s],
  };
}

export function highPass(rate: number, fc = 38, q = 0.5): Biquad {
  const w0 = (2 * Math.PI * fc) / rate;
  const alpha = Math.sin(w0) / (2 * q);
  const c = Math.cos(w0);
  return { b: [(1 + c) / 2, -(1 + c), (1 + c) / 2], a: [1 + alpha, -2 * c, 1 - alpha] };
}

export function filter(x: Float32Array, f: Biquad): Float32Array {
  const [b0, b1, b2] = f.b.map((v) => v / f.a[0]) as [number, number, number];
  const a1 = f.a[1] / f.a[0];
  const a2 = f.a[2] / f.a[0];
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    const yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    y[i] = yi;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = yi;
  }
  return y;
}

/** Integrated loudness in LUFS; -Infinity for silence or under 400 ms of sound. */
export function integratedLoudness(channels: readonly Float32Array[], rate: number): number {
  const shelf = highShelf(rate);
  const hp = highPass(rate);
  const weighted = channels.map((ch) => filter(filter(ch, shelf), hp));
  const n = weighted[0]?.length ?? 0;
  const block = Math.round(0.4 * rate);
  const step = Math.round(0.1 * rate);
  if (n < block) return Number.NEGATIVE_INFINITY;
  const powers: number[] = [];
  for (let start = 0; start + block <= n; start += step) {
    let sum = 0;
    for (const ch of weighted) {
      let s = 0;
      for (let i = start; i < start + block; i++) s += ch[i]! * ch[i]!;
      sum += s / block; // channel weight 1 for left and right
    }
    powers.push(sum);
  }
  const lufs = (p: number) => -0.691 + 10 * Math.log10(p);
  const absGated = powers.filter((p) => lufs(p) > -70);
  if (absGated.length === 0) return Number.NEGATIVE_INFINITY;
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const relGate = lufs(mean(absGated)) - 10;
  const gated = absGated.filter((p) => lufs(p) > relGate);
  return lufs(mean(gated));
}

export function samplePeak(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]!));
  return peak;
}

export interface LoudnessPlan {
  measured: number;
  /** Linear gain to apply. */
  gain: number;
  /** Loudness after the gain (lower than the target when the peak ceiling held it back). */
  result: number;
  limitedByPeak: boolean;
}

/** The gain that brings the mix to `target` LUFS without pushing samples over `ceilingDb`. */
export function planLoudness(channels: readonly Float32Array[], rate: number, target: number, ceilingDb = -1): LoudnessPlan {
  const measured = integratedLoudness(channels, rate);
  if (!Number.isFinite(measured)) return { measured, gain: 1, result: measured, limitedByPeak: false };
  let gain = 10 ** ((target - measured) / 20);
  const peak = samplePeak(channels);
  const ceiling = 10 ** (ceilingDb / 20);
  let limitedByPeak = false;
  if (peak * gain > ceiling && peak > 0) {
    gain = ceiling / peak;
    limitedByPeak = true;
  }
  return { measured, gain, result: measured + 20 * Math.log10(gain), limitedByPeak };
}
