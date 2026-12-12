import { flicksToSeconds, type ClipMask, type MaskKey } from "@framewright/engine-wasm";

/**
 * A tracked mask's centre at media time `sourceSecs` from keys sorted by
 * time: held before the first and after the last, a straight line between.
 */
export function maskPathAt(keys: readonly MaskKey[], sourceSecs: number): { x: number; y: number } | undefined {
  if (keys.length === 0) return undefined;
  const first = keys[0]!;
  if (sourceSecs <= flicksToSeconds(first.at)) return { x: first.x, y: first.y };
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i]!;
    const tb = flicksToSeconds(b.at);
    if (sourceSecs <= tb) {
      const a = keys[i - 1]!;
      const ta = flicksToSeconds(a.at);
      const f = tb > ta ? (sourceSecs - ta) / (tb - ta) : 1;
      return { x: Math.round(a.x + (b.x - a.x) * f), y: Math.round(a.y + (b.y - a.y) * f) };
    }
  }
  const last = keys[keys.length - 1]!;
  return { x: last.x, y: last.y };
}

/** The mask moved along its tracked path, or as set when it has none. */
export function trackedMask(mask: ClipMask | undefined, path: readonly MaskKey[] | undefined, sourceSecs: number): ClipMask | undefined {
  if (!mask || !path?.length) return mask;
  const at = maskPathAt(path, sourceSecs)!;
  return { ...mask, x: at.x, y: at.y };
}
