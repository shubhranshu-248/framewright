import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";

/** Every clip start and end on the timeline, in seconds, sorted, without repeats. */
export function editPoints(view: Pick<ProjectView, "tracks">): number[] {
  const set = new Set<number>();
  for (const t of view.tracks) {
    if (t.hidden) continue;
    for (const c of t.clips) {
      set.add(flicksToSeconds(c.start));
      set.add(flicksToSeconds(c.start + c.duration));
    }
  }
  return [...set].sort((a, b) => a - b);
}

/** The next edit point after `t` (dir 1) or the one before it (dir -1); null at the ends. */
export function nextEditPoint(points: readonly number[], t: number, dir: 1 | -1, eps = 1e-6): number | null {
  if (dir > 0) return points.find((p) => p > t + eps) ?? null;
  for (let i = points.length - 1; i >= 0; i--) if (points[i]! < t - eps) return points[i]!;
  return null;
}
