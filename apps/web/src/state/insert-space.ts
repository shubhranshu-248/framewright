import { secondsToFlicks } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { useProject } from "./project";
import { markedRange, useTimelineRange } from "./timeline-range";

/** Seconds of room Shift+Alt+I makes at the playhead when no In and Out are marked. */
export const DEFAULT_SPACE_SECS = 1;

/** Where to open room and how much: In..Out when both are marked, else the default length at the playhead. */
export function spaceTarget(range: readonly [number, number] | null, playhead: number): { at: number; span: number; what: string } {
  if (range && range[1] > range[0]) return { at: range[0], span: range[1] - range[0], what: "between In and Out" };
  return { at: Math.max(0, playhead), span: DEFAULT_SPACE_SECS, what: "at the playhead" };
}

/**
 * Shift+Alt+I: push everything from the In point (or the playhead) on later,
 * on every unlocked track, to make room for something new. Clips crossing
 * that point are cut there; markers move along. The opposite of extract.
 */
export function insertSpace(): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const t = spaceTarget(markedRange(useTimelineRange.getState()), usePlayback.getState().t);
  try {
    session.insertSpace(secondsToFlicks(t.at), secondsToFlicks(t.span));
    useProject.setState({ notice: `Inserted ${t.span.toFixed(t.span < 10 ? 2 : 1)} s of space ${t.what}` });
    return true;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return false;
  }
}
