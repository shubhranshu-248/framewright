/**
 * A full loudness reading of a mix (EBU R128 / ITU-R BS.1770): integrated,
 * highest momentary (400 ms) and short-term (3 s) loudness, loudness range
 * (EBU Tech 3342) and true peak (4x oversampled), plus where it stands
 * against each platform's target.
 */
import { filter, highPass, highShelf } from "./loudness";

export interface LoudnessReport {
  integrated: number;
  momentaryMax: number;
  shortTermMax: number;
  /** Loudness range, LU. */
  range: number;
  truePeakDb: number;
  samplePeakDb: number;
  seconds: number;
}

export interface PlatformTarget {
  id: string;
  label: string;
  /** Integrated loudness the platform plays at (or asks for), LUFS. */
  lufs: number;
  /** Highest true peak it wants, dBTP. */
  peak: number;
}

/** Common delivery targets (as published by each platform or standard). */
export const PLATFORM_TARGETS: readonly PlatformTarget[] = [
  { id: "youtube", label: "YouTube", lufs: -14, peak: -1 },
  { id: "spotify", label: "Spotify", lufs: -14, peak: -1 },
  { id: "social", label: "TikTok, Reels, Shorts", lufs: -14, peak: -1 },
  { id: "apple-music", label: "Apple Music", lufs: -16, peak: -1 },
  { id: "podcast", label: "Apple Podcasts", lufs: -16, peak: -1 },
  { id: "ebu", label: "TV, EBU R128", lufs: -23, peak: -1 },
  { id: "atsc", label: "TV, ATSC A/85 (US)", lufs: -24, peak: -2 },
];

const lufsOf = (p: number) => (p > 0 ? -0.691 + 10 * Math.log10(p) : Number.NEGATIVE_INFINITY);
const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : Number.NEGATIVE_INFINITY);
const mean = (a: readonly number[]) => a.reduce((x, y) => x + y, 0) / a.length;

/**
 * Mean K-weighted power (summed over channels) of each 100 ms step. Windows
 * of any multiple of 100 ms are averages of these.
 */
export function stepPowers(channels: readonly Float32Array[], rate: number): number[] {
  const shelf = highShelf(rate);
  const hp = highPass(rate);
  const step = Math.round(0.1 * rate);
  const n = channels[0]?.length ?? 0;
  const steps = Math.floor(n / step);
  const out = new Array<number>(steps).fill(0);
  for (const ch of channels) {
    const w = filter(filter(ch, shelf), hp);
    for (let s = 0; s < steps; s++) {
      let sum = 0;
      for (let i = s * step; i < (s + 1) * step; i++) sum += w[i]! * w[i]!;
      out[s]! += sum / step;
    }
  }
  return out;
}

/** Mean power of every window of `len` steps, sliding one step at a time. */
function windows(steps: readonly number[], len: number): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < steps.length; i++) {
    sum += steps[i]!;
    if (i >= len) sum -= steps[i - len]!;
    if (i >= len - 1) out.push(Math.max(0, sum) / len);
  }
  return out;
}

/** Integrated loudness from 400 ms blocks: absolute gate -70, relative gate -10 LU. */
export function integratedFrom(blocks: readonly number[]): number {
  const abs = blocks.filter((p) => lufsOf(p) > -70);
  if (!abs.length) return Number.NEGATIVE_INFINITY;
  const rel = lufsOf(mean(abs)) - 10;
  const gated = abs.filter((p) => lufsOf(p) > rel);
  return lufsOf(mean(gated));
}

/** Loudness range (EBU Tech 3342) from 3 s short-term powers: 10th to 95th percentile after gating. */
export function rangeFrom(shortTerm: readonly number[]): number {
  const abs = shortTerm.filter((p) => lufsOf(p) > -70);
  if (abs.length < 2) return 0;
  const rel = lufsOf(mean(abs)) - 20;
  const l = abs.filter((p) => lufsOf(p) > rel).map(lufsOf).sort((a, b) => a - b);
  if (l.length < 2) return 0;
  const pct = (q: number) => l[Math.min(l.length - 1, Math.max(0, Math.round(q * (l.length - 1))))]!;
  return pct(0.95) - pct(0.1);
}

/** 4x oversampling filter: a windowed sinc, 12 taps per phase. */
const PHASES = [0.25, 0.5, 0.75].map((frac) => {
  const taps: number[] = [];
  for (let k = -5; k <= 6; k++) {
    const x = k - frac;
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / 6.5);
    taps.push(sinc * w);
  }
  const sum = taps.reduce((a, b) => a + b, 0);
  return taps.map((t) => t / sum);
});

/**
 * True peak (linear): the sample peak, or higher where the waveform rises
 * between samples. Only stretches near the sample peak are oversampled, as
 * nowhere else can come close.
 */
export function truePeak(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]!));
  if (peak === 0) return 0;
  let best = peak;
  const near = peak * 0.5;
  for (const ch of channels) {
    for (let i = 5; i < ch.length - 7; i++) {
      if (Math.abs(ch[i]!) < near && Math.abs(ch[i + 1]!) < near) continue;
      for (const taps of PHASES) {
        let v = 0;
        for (let k = 0; k < 12; k++) v += ch[i - 5 + k]! * taps[k]!;
        best = Math.max(best, Math.abs(v));
      }
    }
  }
  return best;
}

export function loudnessReport(channels: readonly Float32Array[], rate: number): LoudnessReport {
  const steps = stepPowers(channels, rate);
  const momentary = windows(steps, 4);
  const shortTerm = windows(steps, 30);
  let sample = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) sample = Math.max(sample, Math.abs(ch[i]!));
  return {
    integrated: integratedFrom(momentary),
    momentaryMax: lufsOf(Math.max(0, ...momentary)),
    shortTermMax: lufsOf(Math.max(0, ...shortTerm)),
    range: rangeFrom(shortTerm),
    truePeakDb: db(truePeak(channels)),
    samplePeakDb: db(sample),
    seconds: (channels[0]?.length ?? 0) / rate,
  };
}

/** How a reading stands against a target: the gain that would meet it, and whether peaks then stay under its ceiling. */
export function versusTarget(r: LoudnessReport, t: PlatformTarget): { change: number; peakAfter: number; ok: boolean } {
  const change = Number.isFinite(r.integrated) ? t.lufs - r.integrated : 0;
  const peakAfter = r.truePeakDb + change;
  return { change, peakAfter, ok: Math.abs(change) <= 1 && r.truePeakDb <= t.peak };
}
