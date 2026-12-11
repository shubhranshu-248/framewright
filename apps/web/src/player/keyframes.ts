import { flicksToSeconds, type LevelKey, type Transform, type TransformKey } from "@framewright/engine-wasm";

const FIELDS = ["x", "y", "scale", "rotation", "cropLeft", "cropRight", "cropTop", "cropBottom"] as const;

/** Straight-line blend between two transforms, rounded like the engine. */
export function lerpTransform(a: Transform, b: Transform, f: number): Transform {
  const out = { ...a };
  for (const k of FIELDS) out[k] = Math.round(a[k] + (b[k] - a[k]) * f);
  return out;
}

/**
 * The transform at media time `sourceSecs` from keyframes sorted by time:
 * held before the first and after the last, a straight line between.
 */
export function transformAt(keys: readonly TransformKey[], sourceSecs: number): Transform | undefined {
  if (keys.length === 0) return undefined;
  const first = keys[0]!;
  if (sourceSecs <= flicksToSeconds(first.at)) return first.transform;
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i]!;
    const tb = flicksToSeconds(b.at);
    if (sourceSecs <= tb) {
      const a = keys[i - 1]!;
      const ta = flicksToSeconds(a.at);
      return lerpTransform(a.transform, b.transform, tb > ta ? (sourceSecs - ta) / (tb - ta) : 1);
    }
  }
  return keys[keys.length - 1]!.transform;
}

/**
 * An opacity or volume value at media time `sourceSecs` from keys sorted by
 * time: held before the first and after the last, a straight line between.
 */
export function levelAt(keys: readonly LevelKey[], sourceSecs: number): number | undefined {
  if (keys.length === 0) return undefined;
  const first = keys[0]!;
  if (sourceSecs <= flicksToSeconds(first.at)) return first.value;
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i]!;
    const tb = flicksToSeconds(b.at);
    if (sourceSecs <= tb) {
      const a = keys[i - 1]!;
      const ta = flicksToSeconds(a.at);
      return tb > ta ? a.value + (b.value - a.value) * ((sourceSecs - ta) / (tb - ta)) : b.value;
    }
  }
  return keys[keys.length - 1]!.value;
}

/** A clip's timing, for converting between timeline and media time. */
interface Timing {
  start: number;
  sourceIn: number;
  speed?: number;
  freeze?: boolean;
}

/** Media time (flicks) shown at timeline time `t` (seconds) in the clip. */
export function sourceAt(c: Timing, tSecs: number): number {
  if (c.freeze) return c.sourceIn;
  const speed = (c.speed ?? 1000) / 1000;
  return c.sourceIn + Math.round((tSecs * 705_600_000 - c.start) * speed);
}

/** Timeline time (seconds) where the clip shows media time `at` (flicks). */
export function timelineAt(c: Timing, at: number): number {
  if (c.freeze) return flicksToSeconds(c.start);
  const speed = (c.speed ?? 1000) / 1000;
  return flicksToSeconds(c.start + (at - c.sourceIn) / speed);
}
