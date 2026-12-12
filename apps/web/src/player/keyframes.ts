import { eased } from "./easing";
import { NO_EFFECTS, flicksToSeconds, type ClipView, type Level, type LevelKey, type Transform, type TransformKey } from "@framewright/engine-wasm";

const FIELDS = ["x", "y", "scale", "rotation", "cropLeft", "cropRight", "cropTop", "cropBottom"] as const;

/** Straight-line blend between two transforms, rounded like the engine. */
export function lerpTransform(a: Transform, b: Transform, f: number): Transform {
  const out = { ...a };
  for (const k of FIELDS) out[k] = Math.round(a[k] + (b[k] - a[k]) * f);
  return out;
}

/**
 * The transform at media time `sourceSecs` from keyframes sorted by time:
 * held before the first and after the last, eased between as the earlier
 * key says (a straight line by default).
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
      return lerpTransform(a.transform, b.transform, eased(a.ease, tb > ta ? (sourceSecs - ta) / (tb - ta) : 1));
    }
  }
  return keys[keys.length - 1]!.transform;
}

/**
 * An opacity or volume value at media time `sourceSecs` from keys sorted by
 * time: held before the first and after the last, eased between as the
 * earlier key says. Levels never overshoot: an overshooting easing stops at
 * the next key's value.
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
      return tb > ta ? a.value + (b.value - a.value) * Math.min(1, eased(a.ease, (sourceSecs - ta) / (tb - ta))) : b.value;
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
  // A freeze frame or still shows one picture, so its keys run on the clip's own clock.
  if (c.freeze) return c.sourceIn + Math.round(tSecs * 705_600_000 - c.start);
  const speed = (c.speed ?? 1000) / 1000;
  return c.sourceIn + Math.round((tSecs * 705_600_000 - c.start) * speed);
}

/** Timeline time (seconds) where the clip shows media time `at` (flicks). */
export function timelineAt(c: Timing, at: number): number {
  if (c.freeze) return flicksToSeconds(c.start + (at - c.sourceIn));
  const speed = (c.speed ?? 1000) / 1000;
  return flicksToSeconds(c.start + (at - c.sourceIn) / speed);
}

/** Key time (seconds) at timeline time `t`: media time, or for a freeze frame the clip's own clock. */
export function keySecs(c: Timing, tSecs: number): number {
  return sourceAt(c, tSecs) / 705_600_000;
}

/**
 * A slow push-in for a photo: from the clip's framing at its first frame
 * to 115% with a slight drift at its last, keeping rotation and crop.
 */
export function kenBurnsKeys(base: Transform): [Transform, Transform] {
  return [
    { ...base },
    { ...base, scale: Math.round(base.scale * 1.15), x: base.x + 20, y: base.y + 12 },
  ];
}

/** A clip's keys for an opacity, volume or effect level (empty when it has none). */
export function levelKeysOf(c: Pick<ClipView, "opacityKeys" | "volumeKeys" | "panKeys" | "effectKeys">, level: Level): readonly LevelKey[] {
  if (level === "opacity") return c.opacityKeys ?? [];
  if (level === "pan") return c.panKeys ?? [];
  if (level === "volume") return c.volumeKeys ?? [];
  return c.effectKeys?.[level] ?? [];
}

/** The value a level has when it is not animated. */
export function fixedLevel(c: Pick<ClipView, "opacity" | "volumeMb" | "pan" | "effects">, level: Level): number {
  if (level === "opacity") return c.opacity ?? 1000;
  if (level === "pan") return c.pan ?? 0;
  if (level === "volume") return c.volumeMb ?? 0;
  return (c.effects ?? NO_EFFECTS)[level] ?? 0;
}
