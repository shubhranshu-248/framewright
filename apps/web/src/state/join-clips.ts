import { secondsToFlicks } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { throughEditAfter, throughEditNear } from "../timeline/through-edit";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Alt+J: join a through edit (a cut that changed nothing, as a split
 * leaves) back into one clip: the selected clip with the next one, or with
 * nothing selected the through edit at the playhead (within half a second).
 */
export function joinThroughEdit(clip?: string): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  const sel = clip ?? useSelection.getState().clip;
  const first = sel ? view.tracks.flatMap((t) => t.clips).find((c) => c.id === sel) : throughEditNear(view, secondsToFlicks(usePlayback.getState().t), secondsToFlicks(0.5));
  if (!first || !throughEditAfter(view, first.id)) {
    useProject.setState({
      notice: sel
        ? "Only a clip cut from the next one, unchanged, can join it: same file, speed and direction, picking up where it stops"
        : "No cut to join at the playhead. Select the clip before a cut, or move the playhead onto it",
    });
    return false;
  }
  try {
    session.joinClip(first.id);
    useSelection.getState().select(first.id);
    useProject.setState({ notice: "Joined the two parts back into one clip" });
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not join: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
