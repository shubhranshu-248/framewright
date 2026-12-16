import { useProject } from "./project";
import { useSelection } from "./selection";
import { frameTargets } from "./frame-style";

/** Picture rates a clip can step at, slowest look last (0 = smooth). */
export const STOP_MOTION_RATES = [0, 15, 12, 8, 6] as const;

/** Step the selected video clips (or `clipId`) to `fps` pictures a second, or smooth with 0; one undo step. */
export function setStopMotion(clipId: string, fps: number): void {
  const { session } = useProject.getState();
  const view = session?.view();
  if (!session || !view) return;
  const ids = frameTargets(view, clipId, useSelection.getState().clips);
  try {
    const n = session.setClipsStopMotion(ids, fps);
    if (n > 1) useProject.setState({ notice: fps ? `Stop motion on ${n} clips` : `Smooth motion on ${n} clips` });
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
  }
}
