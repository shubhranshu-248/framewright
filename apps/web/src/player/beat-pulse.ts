import { IDENTITY_TRANSFORM, flicksToSeconds, type ClipView, type Transform, type TransformKey } from "@framewright/engine-wasm";
import { sourceAt, transformAt } from "./keyframes";

/**
 * Beat-reactive motion (8.9): transform keyframes that make a clip kick on
 * every beat marked on the ruler, on top of whatever position and size it
 * already has.
 */

export type PulseStyle = "zoom" | "shake" | "drop";

export const PULSE_STYLES: { id: PulseStyle; label: string; hint: string }[] = [
  { id: "zoom", label: "Zoom pulse", hint: "A quick 6% push-in on every beat" },
  { id: "shake", label: "Shake", hint: "A short jolt sideways and back on every beat" },
  { id: "drop", label: "Bounce", hint: "Dips down and springs back on every beat" },
];

/** Most keys a clip may hold (the engine's limit). */
const MAX_KEYS = 512;

/** How long a kick takes to settle, seconds. */
export const PULSE_SECS = 0.18;

/** The transform at the peak of a kick (and a mid point for shake/bounce), from the base. */
function kick(base: Transform, style: PulseStyle, amount: number): Transform[] {
  switch (style) {
    case "zoom":
      return [{ ...base, scale: Math.min(8000, Math.round(base.scale * (1 + 0.06 * amount))) }];
    case "shake": {
      const dx = Math.round(14 * amount);
      return [
        { ...base, x: base.x + dx, y: base.y - Math.round(dx / 2) },
        { ...base, x: base.x - Math.round(dx / 2), y: base.y + Math.round(dx / 3) },
      ];
    }
    case "drop": {
      const dy = Math.round(20 * amount);
      return [
        { ...base, y: base.y - dy, scale: Math.round(base.scale * (1 + 0.02 * amount)) },
        { ...base, y: base.y + Math.round(dy / 4) },
      ];
    }
  }
}

/**
 * Keys for `clip` that kick on each of `beats` (timeline flicks) inside it.
 * `amount` scales the kick (1 = normal). The clip's own animation (or fixed
 * transform) is kept as the base the kicks ride on. Returns keys at media
 * times, sorted, within the engine's limit (later beats are left out if
 * there are too many).
 */
export function pulseKeys(clip: ClipView, beats: readonly number[], style: PulseStyle, amount = 1, fps = 30): TransformKey[] {
  const start = flicksToSeconds(clip.start);
  const end = flicksToSeconds(clip.start + clip.duration);
  const own = clip.transformKeys ?? [];
  const frame = 1 / fps;
  const baseAt = (t: number): Transform => (own.length ? (transformAt(own, sourceAt(clip, t) / 705_600_000) ?? IDENTITY_TRANSFORM) : (clip.transform ?? IDENTITY_TRANSFORM));
  const keys: TransformKey[] = [];
  const push = (t: number, tr: Transform) => {
    const at = sourceAt(clip, Math.min(end - frame / 2, Math.max(start, t)));
    const last = keys[keys.length - 1];
    if (last && at <= last.at) return;
    keys.push({ at, transform: tr });
  };
  push(start, baseAt(start));
  const inside = beats.map(flicksToSeconds).filter((b) => b > start + frame && b < end - frame);
  for (let i = 0; i < inside.length; i++) {
    const b = inside[i]!;
    const next = inside[i + 1] ?? end;
    // The kick settles before the next beat, however fast the music.
    const settle = Math.min(PULSE_SECS, (next - b) * 0.8);
    const peaks = kick(baseAt(b), style, amount);
    const per = 1 + peaks.length + 1;
    if (keys.length + per > MAX_KEYS - 1) break;
    push(b - frame, baseAt(b - frame));
    push(b, peaks[0]!);
    if (peaks[1]) push(b + settle / 2, peaks[1]);
    push(b + settle, baseAt(b + settle));
  }
  push(end - frame, baseAt(end - frame));
  return keys;
}

/** How many beats fall inside a clip. */
export function beatsIn(clip: ClipView, beats: readonly number[]): number {
  return beats.filter((b) => b > clip.start && b < clip.start + clip.duration).length;
}
