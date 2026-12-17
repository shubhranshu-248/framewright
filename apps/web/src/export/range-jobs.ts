import { flicksToSeconds, type MarkerView } from "@framewright/engine-wasm";

export interface RangeJob {
  from: number;
  to: number;
  /** The marker's name, cleaned to use in a file name. */
  name: string;
}

/** A name that every system accepts in a file name ("Scene 1/2?" -> "Scene 1-2"). */
export function fileSafe(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().replace(/^[.-]+|[.-]+$/g, "");
}

/**
 * One export per range marker, in time order, cut off at the end of the
 * timeline; ranges that start past the end are left out. Names repeat-proof:
 * a second "Intro" becomes "Intro 2".
 */
export function rangeMarkerJobs(markers: readonly MarkerView[], end: number): RangeJob[] {
  const seen = new Map<string, number>();
  const out: RangeJob[] = [];
  for (const m of markers) {
    if (!m.length) continue;
    const from = flicksToSeconds(m.at);
    const to = Math.min(end, flicksToSeconds(m.at + m.length));
    if (to <= from) continue;
    const base = fileSafe(m.name) || `Range ${out.length + 1}`;
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    out.push({ from, to, name: n > 1 ? `${base} ${n}` : base });
  }
  return out.sort((a, b) => a.from - b.from);
}
