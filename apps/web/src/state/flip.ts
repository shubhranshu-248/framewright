import { useProject } from "./project";
import { useSelection } from "./selection";
import { frameTargets } from "./frame-style";

/** Bit 1 mirrors left to right, bit 2 turns the picture upside down. */
export const FLIP_HORIZONTAL = 1;
export const FLIP_VERTICAL = 2;

/** `current` with `bit` switched on or off. */
export function toggledFlip(current: number | undefined, bit: number): number {
  return ((current ?? 0) ^ bit) & 3;
}

/** Flip the selected video clips (or `clipId`) by `bit`, following the clicked clip's new value; one undo step. */
export function toggleFlip(clipId: string, bit: number): void {
  const { session } = useProject.getState();
  const view = session?.view();
  if (!session || !view) return;
  const clip = view.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
  if (!clip) return;
  const next = toggledFlip(clip.flip, bit);
  const ids = frameTargets(view, clipId, useSelection.getState().clips);
  try {
    const n = session.setClipsFlip(ids, next);
    if (n > 1) useProject.setState({ notice: `Flipped ${n} clips` });
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
  }
}
