import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";

export interface RangePoint {
  secs: number;
  label: string;
}

/** The span of the selected clips in seconds, or null when none are selected. */
export function selectionSpan(view: ProjectView, ids: readonly string[]): readonly [number, number] | null {
  const want = new Set(ids);
  let lo = Infinity;
  let hi = -Infinity;
  for (const t of view.tracks)
    for (const c of t.clips)
      if (want.has(c.id)) {
        lo = Math.min(lo, flicksToSeconds(c.start));
        hi = Math.max(hi, flicksToSeconds(c.start + c.duration));
      }
  return hi > lo ? [lo, hi] : null;
}

/**
 * The places an export range can start or end, in time order: markers, the
 * timeline In and Out (I / O) and the edges of the selected clips. Points at
 * or past the end, and repeats, are left out (the first label wins).
 */
export function rangePoints(
  end: number,
  marks: readonly { secs: number; name: string }[],
  inOut: { in: number | null; out: number | null },
  selection: readonly [number, number] | null,
): RangePoint[] {
  const all: RangePoint[] = [];
  if (inOut.in !== null) all.push({ secs: inOut.in, label: "Timeline In" });
  if (inOut.out !== null) all.push({ secs: inOut.out, label: "Timeline Out" });
  if (selection) all.push({ secs: selection[0], label: "Selection start" }, { secs: selection[1], label: "Selection end" });
  for (const m of marks) all.push({ secs: m.secs, label: m.name || "Marker" });
  const seen = new Set<number>();
  return all
    .filter((p) => p.secs > 0 && p.secs < end)
    .filter((p) => {
      const k = Math.round(p.secs * 1000);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.secs - b.secs);
}
