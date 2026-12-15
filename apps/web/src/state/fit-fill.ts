import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";

/**
 * Fit to fill: the clip's speed changes so it runs right up to the next
 * clip on its track, showing the same media, with nothing else moving.
 */

/** How long the clip would last if it filled the gap after it (flicks), or null when there is no gap or no next clip. */
export function fillLength(view: ProjectView, clipId: string): number | null {
  for (const t of view.tracks) {
    const c = t.clips.find((x) => x.id === clipId);
    if (!c) continue;
    if (c.title || c.adjustment || c.freeze) return null;
    const end = c.start + c.duration;
    const next = t.clips.filter((o) => o.id !== c.id && o.start >= end).sort((a, b) => a.start - b.start)[0];
    if (!next || next.start <= end) return null;
    return next.start - c.start;
  }
  return null;
}

export function fitToFill(clipId: string): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const length = fillLength(session.view(), clipId);
  if (length === null) {
    useProject.setState({ notice: "Fit to fill needs a gap between this clip and the next one on its track" });
    return false;
  }
  try {
    const speed = session.fitToFill(clipId, length);
    useProject.setState({ notice: `Fit to fill: ${(speed / 10).toFixed(1)}% speed, ${flicksToSeconds(length).toFixed(2)} s` });
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not fit to fill: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
