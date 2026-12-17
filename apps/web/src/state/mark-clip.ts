import { flicksToSeconds, secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { useTimelineRange } from "./timeline-range";

/**
 * The span (seconds) Mark clip (X) sets In and Out to: around the selected
 * clips, or else the clip under the playhead on the highest video track that
 * has one (then audio). Null when there is nothing to mark.
 */
export function markClipSpan(view: ProjectView, selected: readonly string[], t: number): readonly [number, number] | null {
  const pick = new Set(selected);
  let from = Infinity;
  let to = -Infinity;
  for (const tr of view.tracks)
    for (const c of tr.clips)
      if (pick.has(c.id)) {
        from = Math.min(from, c.start);
        to = Math.max(to, c.start + c.duration);
      }
  if (from < to) return [flicksToSeconds(from), flicksToSeconds(to)];
  const at = secondsToFlicks(t);
  const order = [...view.tracks.filter((tr) => tr.kind === "video").reverse(), ...view.tracks.filter((tr) => tr.kind === "audio")];
  for (const tr of order) {
    const c = tr.clips.find((x) => at >= x.start && at < x.start + x.duration);
    if (c) return [flicksToSeconds(c.start), flicksToSeconds(c.start + c.duration)];
  }
  return null;
}

/** X: set the timeline In and Out around the selected clips, or the clip under the playhead. */
export function markClip(): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const sel = useSelection.getState();
  const span = markClipSpan(session.view(), sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : [], usePlayback.getState().t);
  if (!span) {
    useProject.setState({ notice: "Select a clip, or put the playhead over one, then press X to mark it" });
    return false;
  }
  const r = useTimelineRange.getState();
  r.mark("in", span[0]);
  r.mark("out", span[1]);
  const len = span[1] - span[0];
  useProject.setState({ notice: `Marked In and Out around ${sel.clips.length > 1 ? `${sel.clips.length} clips` : "the clip"} (${len < 10 ? len.toFixed(1) : Math.round(len)} s)` });
  return true;
}
