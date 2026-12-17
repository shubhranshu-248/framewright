import { syncOffset, syncText } from "../timeline/sync";
import { useProject } from "./project";

/**
 * Put a linked clip back in sync with its partner (picture or sound of the
 * same file): "move" shifts it along the track, "slip" keeps it in place
 * and changes which part of the file it plays.
 */
export function resync(clipId: string, how: "move" | "slip"): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  const off = syncOffset(view, clipId);
  if (!off) {
    useProject.setState({ notice: off === 0 ? "Already in sync" : "This clip has no linked picture or sound of the same file" });
    return false;
  }
  const track = view.tracks.find((t) => t.clips.some((c) => c.id === clipId))!;
  const clip = track.clips.find((c) => c.id === clipId)!;
  try {
    if (how === "move") session.moveClips([{ clip: clipId, track: track.id, start: clip.start + off }]);
    else session.slipClip(clipId, -off);
  } catch {
    useProject.setState({ notice: how === "move" ? "Can't move it into sync: something is in the way on its track; try slipping it" : "Can't slip it into sync: the file doesn't run far enough; try moving it" });
    return false;
  }
  useProject.setState({ notice: `Back in sync (it was ${syncText(view, off)})` });
  return true;
}
