import { secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { useProject } from "./project";
import { useSelection } from "./selection";

/** The clip last copied with Ctrl+C (its id; the clip itself stays in the project). */
let copied: string | null = null;

export function copySelected(): boolean {
  const id = useSelection.getState().clip;
  if (!id) {
    useProject.setState({ notice: "Select a clip to copy" });
    return false;
  }
  copied = id;
  useProject.setState({ notice: "Copied the clip" });
  return true;
}

/** Tracks to try for a clip, its own first, then others of the same kind (titles go on video). */
export function tracksFor(view: ProjectView, clipId: string): string[] {
  const own = view.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  if (!own) return [];
  return [own.id, ...view.tracks.filter((t) => t.kind === own.kind && t.id !== own.id).map((t) => t.id)];
}

function place(clipId: string, start: number, label: string): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  if (!view.tracks.some((t) => t.clips.some((c) => c.id === clipId))) {
    useProject.setState({ notice: "The copied clip is no longer in the project" });
    return false;
  }
  for (const track of tracksFor(view, clipId)) {
    try {
      const [id] = session.pasteClips([{ clip: clipId, track, start }]);
      if (id) useSelection.getState().select(id);
      useProject.setState({ notice: label });
      return true;
    } catch {
      // Taken on this track: try the next one.
    }
  }
  useProject.setState({ notice: "No room for the clip there on any matching track" });
  return false;
}

/** Ctrl+V: the copied clip at the playhead. */
export function pasteAtPlayhead(): boolean {
  if (!copied) {
    useProject.setState({ notice: "Copy a clip first (Ctrl+C)" });
    return false;
  }
  return place(copied, secondsToFlicks(usePlayback.getState().t), "Pasted the clip at the playhead");
}

/** Ctrl+D: a copy of the selected clip right after it. */
export function duplicateSelected(): boolean {
  const session = useProject.getState().session;
  const id = useSelection.getState().clip;
  if (!session || !id) {
    useProject.setState({ notice: "Select a clip to duplicate" });
    return false;
  }
  const clip = session.view().tracks.flatMap((t) => t.clips).find((c) => c.id === id);
  if (!clip) return false;
  return place(id, clip.start + clip.duration, "Duplicated the clip");
}
