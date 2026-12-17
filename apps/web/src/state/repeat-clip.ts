import { flicksToSeconds, secondsToFlicks } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { timelineEnd } from "../player/resolve";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { useTimelineRange } from "./timeline-range";

/**
 * Where Repeat clip fills up to, seconds: the timeline Out when it is after
 * the clip, else the playhead when it is after the clip, else the end of
 * the timeline. Null when none is after the clip.
 */
export function repeatTarget(clipEnd: number, out: number | null, playhead: number, end: number): { to: number; what: string } | null {
  const after = (t: number | null) => t !== null && t > clipEnd + 1e-3;
  if (after(out)) return { to: out!, what: "the Out point" };
  if (after(playhead)) return { to: playhead, what: "the playhead" };
  if (after(end)) return { to: end, what: "the end of the timeline" };
  return null;
}

/** Alt+R: repeat the selected clip back to back up to the Out point, the playhead or the end. */
export function repeatSelectedClip(): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const sel = useSelection.getState();
  const id = sel.clip ?? sel.clips[0];
  const view = session.view();
  const c = id ? view.tracks.flatMap((t) => t.clips).find((x) => x.id === id) : undefined;
  if (!c) {
    useProject.setState({ notice: "Select a clip to repeat" });
    return 0;
  }
  const target = repeatTarget(flicksToSeconds(c.start + c.duration), useTimelineRange.getState().out, usePlayback.getState().t, timelineEnd(view));
  if (!target) {
    useProject.setState({ notice: "Put the playhead or the Out point after the clip: it repeats up to there" });
    return 0;
  }
  try {
    const ids = session.repeatClip(c.id, secondsToFlicks(target.to));
    useProject.setState({
      notice: ids.length ? `Repeated the clip ${ids.length} time${ids.length === 1 ? "" : "s"}, up to ${target.what} or the next clip` : "No room after the clip: the next clip starts right there",
    });
    return ids.length;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return 0;
  }
}
