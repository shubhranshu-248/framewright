import { FLICKS_PER_SECOND, type ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/** Frames per nudge; Shift moves ten. */
export const NUDGE_FRAMES = 1;
export const NUDGE_FRAMES_SHIFT = 10;

export interface NudgeMove {
  clip: string;
  track: string;
  start: number;
}

/**
 * Where the selected clips land when nudged by `frames` (negative = left),
 * rounded to whole frames. Clips on locked tracks stay. Null when a clip
 * would go before the start of the timeline.
 */
export function nudgePlan(view: ProjectView, ids: readonly string[], frames: number): NudgeMove[] | null {
  const want = new Set(ids);
  const step = Math.round((frames * FLICKS_PER_SECOND * view.fpsDen) / view.fpsNum);
  const out: NudgeMove[] = [];
  for (const t of view.tracks) {
    if (t.locked) continue;
    for (const c of t.clips) {
      if (!want.has(c.id)) continue;
      const start = c.start + step;
      if (start < 0) return null;
      out.push({ clip: c.id, track: t.id, start });
    }
  }
  return out;
}

/** Alt+, / Alt+. : move the selected clips one frame (Shift: ten) in one undo step. */
export function nudgeSelected(direction: -1 | 1, big: boolean): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const sel = useSelection.getState();
  const ids = sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : [];
  if (!ids.length) {
    useProject.setState({ notice: "Select a clip to nudge it" });
    return 0;
  }
  const frames = direction * (big ? NUDGE_FRAMES_SHIFT : NUDGE_FRAMES);
  const plan = nudgePlan(session.view(), ids, frames);
  if (plan === null) {
    useProject.setState({ notice: "A clip is already at the start of the timeline" });
    return 0;
  }
  if (!plan.length) {
    useProject.setState({ notice: "The selected clips are on locked tracks" });
    return 0;
  }
  try {
    session.moveClips(plan);
  } catch {
    useProject.setState({ notice: "No room: a clip would overlap its neighbour" });
    return 0;
  }
  const n = Math.abs(frames);
  useProject.setState({ notice: `Nudged ${plan.length} clip${plan.length === 1 ? "" : "s"} ${n} frame${n === 1 ? "" : "s"} ${direction < 0 ? "left" : "right"}` });
  return plan.length;
}
