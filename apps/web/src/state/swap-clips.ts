import type { ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

export type SwapMove = { clip: string; track: string; start: number };

/**
 * Swap clip `id` with its neighbour on the same track (`dir` -1: the clip
 * before, 1: the clip after). The pair keeps its place and the space between
 * them: the neighbour takes the clip's old start and the clip ends where the
 * neighbour ended. Null at the end of the track or on a locked track.
 */
export function swapPlan(view: ProjectView, id: string, dir: -1 | 1): SwapMove[] | null {
  for (const t of view.tracks) {
    const clips = [...t.clips].sort((a, b) => a.start - b.start);
    const i = clips.findIndex((c) => c.id === id);
    if (i < 0) continue;
    if (t.locked) return null;
    const other = clips[i + dir];
    if (!other) return null;
    const [first, second] = dir === 1 ? [clips[i]!, other] : [other, clips[i]!];
    const end = second.start + second.duration;
    return [
      { clip: second.id, track: t.id, start: first.start },
      { clip: first.id, track: t.id, start: end - first.duration },
    ];
  }
  return null;
}

/** Alt+[ / Alt+]: move the selected clip one place earlier or later on its track, swapping with its neighbour. */
export function swapSelected(dir: -1 | 1): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const id = useSelection.getState().clip;
  if (!id) {
    useProject.setState({ notice: "Select a clip, then press Alt+[ or Alt+] to swap it with the clip before or after" });
    return false;
  }
  const plan = swapPlan(session.view(), id, dir);
  if (!plan) {
    useProject.setState({ notice: dir === 1 ? "No clip after it on this track to swap with" : "No clip before it on this track to swap with" });
    return false;
  }
  try {
    session.moveClips(plan);
    useProject.setState({ notice: dir === 1 ? "Swapped with the next clip" : "Swapped with the clip before" });
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not swap: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
