import { flicksToSeconds, type ClipView, type LevelKey } from "@framewright/engine-wasm";
import { sourceAt } from "./keyframes";

/**
 * Auto ducking: lower the music wherever someone speaks. Speech is found
 * from the voice track's waveform peaks (no model, nothing leaves the
 * device), then each music clip gets volume keyframes that dip under it.
 * The keys are ordinary keyframes, so they can be adjusted by hand after.
 */

export interface DuckOptions {
  /** How far the music goes down, millibels (1200 = 12 dB). */
  depthMb: number;
  /** Peak level that counts as speech, 0..255 of full scale (4 ≈ -36 dBFS). */
  threshold: number;
  /** Seconds the music takes to go down before speech, and to come back after it. */
  attack: number;
  release: number;
  /** Pauses shorter than this stay ducked, seconds. */
  bridge: number;
}

export const DUCK_DEFAULTS: DuckOptions = { depthMb: 1200, threshold: 4, attack: 0.25, release: 0.6, bridge: 0.8 };

export type Span = [number, number];

/** Spans (seconds into the file) where the peaks are above the threshold, short pauses bridged. */
export function loudSpans(peaks: Uint8Array, rate: number, o: Pick<DuckOptions, "threshold" | "bridge">): Span[] {
  const out: Span[] = [];
  let start = -1;
  for (let i = 0; i <= peaks.length; i++) {
    const loud = i < peaks.length && peaks[i]! >= o.threshold;
    if (loud && start < 0) start = i;
    if (!loud && start >= 0) {
      out.push([start / rate, i / rate]);
      start = -1;
    }
  }
  return mergeSpans(out, o.bridge);
}

/** Sort spans and join those less than `gap` apart. */
export function mergeSpans(spans: readonly Span[], gap: number): Span[] {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s[0] - last[1] < gap) last[1] = Math.max(last[1], s[1]);
    else out.push([s[0], s[1]]);
  }
  return out;
}

/** Where a clip's sound is loud, in timeline seconds, from its file's peaks. */
export function clipSpans(clip: ClipView, peaks: Uint8Array, rate: number, o: Pick<DuckOptions, "threshold" | "bridge">): Span[] {
  if (clip.freeze) return [];
  const speed = (clip.speed ?? 1000) / 1000;
  const start = flicksToSeconds(clip.start);
  const end = start + flicksToSeconds(clip.duration);
  const srcIn = flicksToSeconds(clip.sourceIn);
  const out: Span[] = [];
  for (const [a, b] of loudSpans(peaks, rate, o)) {
    const ta = start + (a - srcIn) / speed;
    const tb = start + (b - srcIn) / speed;
    const s = Math.max(ta, start);
    const e = Math.min(tb, end);
    if (e > s) out.push([s, e]);
  }
  return out;
}

/** Volume keys (media time) that dip a music clip under the speech spans (timeline seconds). */
export function duckKeys(clip: ClipView, speech: readonly Span[], o: DuckOptions): LevelKey[] {
  const base = clip.volumeMb ?? 0;
  const low = Math.max(-6000, base - o.depthMb);
  const start = flicksToSeconds(clip.start);
  const end = start + flicksToSeconds(clip.duration);
  // Each dip with its ramps, joined where ramps would overlap.
  const dips = mergeSpans(
    speech.filter(([s, e]) => e + o.release > start && s - o.attack < end),
    o.attack + o.release,
  );
  const points: [number, number][] = [];
  for (const [s, e] of dips) {
    points.push([s - o.attack, base], [s, low], [e, low], [e + o.release, base]);
  }
  if (points.length === 0) return [];
  // Clamp into the clip: a dip that starts before the clip starts ducked.
  const inside = points
    .map(([t, v]) => [Math.min(Math.max(t, start), end), v] as [number, number])
    .filter((p, i, all) => i === 0 || p[0] > all[i - 1]![0] || p[1] !== all[i - 1]![1]);
  const keys: LevelKey[] = [];
  for (const [t, v] of inside) {
    const at = sourceAt(clip, t);
    const prev = keys[keys.length - 1];
    if (prev && at <= prev.at) prev.value = Math.min(prev.value, v);
    else keys.push({ at, value: v });
  }
  return keys;
}
