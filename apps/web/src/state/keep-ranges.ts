import { flicksToSeconds, secondsToFlicks } from "@framewright/engine-wasm";
import { timelineEnd } from "../player/resolve";
import { useProject } from "./project";
import { markedRange, useTimelineRange } from "./timeline-range";

/** The stretches of 0..end outside every kept range (seconds), merged and in order. */
export function outside(keep: readonly (readonly [number, number])[], end: number): [number, number][] {
  const ks = keep
    .map(([a, b]) => [Math.max(0, a), Math.min(end, b)] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  let at = 0;
  for (const [a, b] of ks) {
    if (a > at + 1e-6) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (end > at + 1e-6) out.push([at, end]);
  return out;
}

function keep(ranges: readonly (readonly [number, number])[], what: string): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const view = session.view();
  const end = timelineEnd(view);
  const cut = outside(ranges, end);
  if (cut.length === 0) {
    useProject.setState({ notice: `Nothing to remove: ${what} already covers the whole timeline` });
    return 0;
  }
  try {
    const removed = flicksToSeconds(session.removeRanges(cut.map(([a, b]) => [secondsToFlicks(a), secondsToFlicks(b)] as const), `Keep ${what}`));
    useTimelineRange.getState().clear();
    useProject.setState({ notice: `Kept ${what}: removed ${removed.toFixed(1)} s and closed up` });
    return removed;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return 0;
  }
}

/** Ctrl+': remove everything outside In..Out on every unlocked track, closing up. */
export function keepInOut(): number {
  const r = markedRange(useTimelineRange.getState());
  if (!r) {
    useProject.setState({ notice: "Mark an In (I) and an Out (O) on the timeline first" });
    return 0;
  }
  return keep([r], "In to Out");
}

/** Ctrl+Shift+': keep only what the range markers cover (an assembly of the good parts). */
export function keepRangeMarkers(): number {
  const markers = useProject.getState().session?.view().markers ?? [];
  const ranges = markers.filter((m) => m.length).map((m) => [flicksToSeconds(m.at), flicksToSeconds(m.at + m.length!)] as const);
  if (ranges.length === 0) {
    useProject.setState({ notice: "Add range markers (Shift+Alt+M) over the parts to keep first" });
    return 0;
  }
  return keep(ranges, "the range markers");
}
