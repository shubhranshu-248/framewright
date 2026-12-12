import { create } from "zustand";
import { secondsToFlicks } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { useProject } from "./project";

/**
 * The timeline's In and Out points (I / O, Shift clears), seconds. View
 * state like the playhead: not saved with the project and not undoable.
 */
export interface TimelineRange {
  in: number | null;
  out: number | null;
  mark: (edge: "in" | "out", t: number | null) => void;
  clear: () => void;
}

export const useTimelineRange = create<TimelineRange>((set) => ({
  in: null,
  out: null,
  mark: (edge, t) => set(edge === "in" ? { in: t } : { out: t }),
  clear: () => set({ in: null, out: null }),
}));

/** The marked range as `[from, to]` seconds, or null unless both ends are set and Out is after In. */
export function markedRange(r: { in: number | null; out: number | null }): readonly [number, number] | null {
  if (r.in === null || r.out === null || r.out <= r.in) return null;
  return [r.in, r.out];
}

function tc(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, "0")}`;
}

/** I / O at the playhead; with Shift, clear that point. */
export function markAtPlayhead(edge: "in" | "out", clear: boolean): void {
  const t = clear ? null : usePlayback.getState().t;
  useTimelineRange.getState().mark(edge, t);
  const name = edge === "in" ? "In" : "Out";
  useProject.setState({ notice: t === null ? `Cleared the timeline ${name}` : `Timeline ${name} at ${tc(t)}` });
}

/**
 * Lift (;) leaves a gap where the range was; extract (') closes it up.
 * Works on every unlocked track, in one undo step, then clears the range.
 */
export function removeMarkedRange(closeGap: boolean): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const range = markedRange(useTimelineRange.getState());
  if (!range) {
    useProject.setState({ notice: "Mark an In (I) and an Out (O) on the timeline first" });
    return 0;
  }
  try {
    const n = session.removeRange(secondsToFlicks(range[0]), secondsToFlicks(range[1]), closeGap);
    if (closeGap) useTimelineRange.getState().clear();
    useProject.setState({
      notice: n ? `${closeGap ? "Extracted" : "Lifted"} ${tc(range[1] - range[0])} from ${n} clip${n === 1 ? "" : "s"}` : "No clips between In and Out",
    });
    return n;
  } catch (err) {
    useProject.setState({ notice: err instanceof Error ? err.message : String(err) });
    return 0;
  }
}
