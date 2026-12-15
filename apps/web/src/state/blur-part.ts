import type { ClipMask, ClipView, ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Blur part of the picture (a number plate, a screen, a name badge): the
 * clip is copied, silent, onto a new top track for its whole length, cut
 * to a box and blurred hard, in one undo step. The copy is then selected
 * so the box can be moved and sized, and made to follow its subject.
 */
export const BLUR_BOX: Omit<ClipMask, "invert"> = { shape: "rect", x: 500, y: 500, width: 300, height: 200, feather: 30 };
export const BLUR_STRENGTH = 1000;

/** Whether a clip can have a part blurred: a moving picture on a video track. */
export function canBlurPart(view: ProjectView, c: ClipView): boolean {
  if (c.title || c.adjustment || c.freeze) return false;
  const m = view.media.find((x) => x.id === c.media);
  return !!m?.hasVideo && !m.still && view.tracks.some((t) => t.kind === "video" && t.clips.some((x) => x.id === c.id));
}

export function blurPart(clipId: string): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const c = session.view().tracks.flatMap((t) => t.clips).find((x) => x.id === clipId);
  if (!c) return false;
  try {
    const { clip } = session.blurCopyAbove(c.id, c.start, c.start + c.duration, BLUR_BOX, BLUR_STRENGTH, "Blur part");
    useSelection.getState().select(clip);
    useProject.setState({ notice: "Blurred a box in the middle: move and size it under Mask in the Inspector, and Track it to follow what it hides" });
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not blur part: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
