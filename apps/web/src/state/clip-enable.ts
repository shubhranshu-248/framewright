import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Switch clips off and on (Shift+E): an off clip stays where it is, dimmed
 * on the timeline, but is not seen, heard or exported. Handy for trying a
 * cut without losing the clip.
 */

/** The clips Shift+E acts on: the selection, or `clipId` when it is not part of it. */
export function enableTargets(selected: readonly string[], clipId?: string): string[] {
  if (clipId && !selected.includes(clipId)) return [clipId];
  return [...selected];
}

/** Switch the clips off, unless every one is already off, then back on. Says what happened. */
export function toggleClipsEnabled(clipId?: string): number {
  const { session } = useProject.getState();
  const view = session?.view();
  if (!session || !view) return 0;
  const ids = enableTargets(useSelection.getState().clips, clipId);
  if (!ids.length) {
    useProject.setState({ notice: "Select clips to switch off or on" });
    return 0;
  }
  const clips = view.tracks.flatMap((t) => t.clips).filter((c) => ids.includes(c.id));
  const off = clips.length > 0 && clips.every((c) => c.disabled);
  try {
    const n = session.setClipsDisabled(ids, !off);
    if (n) useProject.setState({ notice: off ? `Switched ${n} clip${n === 1 ? "" : "s"} back on` : `Switched ${n} clip${n === 1 ? "" : "s"} off: kept on the timeline, not played or exported` });
    return n;
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
    return 0;
  }
}
