import type { ClipMask } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { canBlurPart } from "./blur-part";

/**
 * Spotlight: everything but one soft oval goes darker and a little greyer,
 * so the eye goes to what matters (a product, a face, a button on a
 * screen). Made as a darkened, silent copy of the clip on a new top track
 * with the oval cut out of it, in one undo step; the copy is then selected
 * so the oval can be moved, sized and tracked to follow its subject.
 */
export const SPOT_OVAL: Omit<ClipMask, "invert"> = { shape: "ellipse", x: 500, y: 500, width: 380, height: 520, feather: 150 };
/** How much darker the rest of the picture goes, thousandths of a stop. */
export const SPOT_DIM = 1500;

/** Same clips as blur-a-part: a moving picture on a video track. */
export const canSpotlight = canBlurPart;

export function spotlight(clipId: string): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const c = session.view().tracks.flatMap((t) => t.clips).find((x) => x.id === clipId);
  if (!c) return false;
  try {
    const { clip } = session.spotlightCopyAbove(c.id, c.start, c.start + c.duration, SPOT_OVAL, SPOT_DIM, "Spotlight");
    useSelection.getState().select(clip);
    useProject.setState({ notice: "Spotlight added: move and size the oval under Mask in the Inspector, and Track it to follow your subject" });
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not add a spotlight: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
