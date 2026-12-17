import { secondsToFlicks, type ClipView, type Flicks } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Extend edit (E): move the selected clip's nearer edge to the playhead.
 * Past the clip's end the end stretches out to it, before its start the
 * start reaches back; inside the clip the nearer edge trims in. Other clips
 * stay where they are (no ripple), so the clip must have the media and the
 * room to reach.
 */
export function extendPlan(c: Pick<ClipView, "start" | "duration">, at: Flicks): { edge: "head" | "tail"; delta: Flicks } | null {
  const end = c.start + c.duration;
  if (at === c.start || at === end) return null;
  if (at > end) return { edge: "tail", delta: at - end };
  if (at < c.start) return { edge: "head", delta: at - c.start };
  return at - c.start < end - at ? { edge: "head", delta: at - c.start } : { edge: "tail", delta: at - end };
}

export function extendToPlayhead(): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const id = useSelection.getState().clip;
  const c = id ? session.view().tracks.flatMap((t) => t.clips).find((x) => x.id === id) : undefined;
  if (!c) {
    useProject.setState({ notice: "Select a clip, then press E to bring its nearer edge to the playhead" });
    return false;
  }
  const plan = extendPlan(c, secondsToFlicks(usePlayback.getState().t));
  if (!plan) {
    useProject.setState({ notice: "The clip already starts or ends at the playhead" });
    return false;
  }
  try {
    session.trimClip(c.id, plan.edge, plan.delta);
    useProject.setState({ notice: plan.edge === "head" ? "Moved the clip's start to the playhead" : "Moved the clip's end to the playhead" });
    return true;
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    useProject.setState({ notice: `Can't reach the playhead: ${why}` });
    return false;
  }
}
