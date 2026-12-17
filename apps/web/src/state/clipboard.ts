import { secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { useProject } from "./project";
import { useSelection } from "./selection";

/** The clips last copied with Ctrl+C (ids; the clips themselves stay in the project). */
let copied: string[] = [];

export function copySelected(): boolean {
  const ids = useSelection.getState().clips;
  if (ids.length === 0) {
    useProject.setState({ notice: "Select a clip to copy" });
    return false;
  }
  copied = [...ids];
  useProject.setState({ notice: ids.length > 1 ? `Copied ${ids.length} clips` : "Copied the clip" });
  return true;
}

/** Several clips: each on its own track, keeping their spacing, the earliest at `at`. */
function placeMany(ids: string[], at: number): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  const found = view.tracks.flatMap((t) => t.clips.filter((c) => ids.includes(c.id)).map((c) => ({ c, track: t.id })));
  if (found.length === 0) {
    useProject.setState({ notice: "The copied clips are no longer in the project" });
    return false;
  }
  const first = Math.min(...found.map((f) => f.c.start));
  try {
    const made = session.pasteClips(found.map((f) => ({ clip: f.c.id, track: f.track, start: at + (f.c.start - first) })));
    useSelection.getState().selectMany(made);
    useProject.setState({ notice: `Pasted ${made.length} clips` });
    return true;
  } catch {
    useProject.setState({ notice: "No room for the clips there" });
    return false;
  }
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
  if (copied.length === 0) {
    useProject.setState({ notice: "Copy a clip first (Ctrl+C)" });
    return false;
  }
  const at = secondsToFlicks(usePlayback.getState().t);
  return copied.length > 1 ? placeMany(copied, at) : place(copied[0]!, at, "Pasted the clip at the playhead");
}

/**
 * Ctrl+Shift+V: paste the copied clips at the playhead and push everything
 * after it later to make room, on every unlocked track. Clips under the
 * playhead are cut there. One undo step.
 */
export function pasteInsertAtPlayhead(): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  if (copied.length === 0) {
    useProject.setState({ notice: "Copy a clip first (Ctrl+C)" });
    return false;
  }
  const view = session.view();
  const found = view.tracks.flatMap((t) => t.clips.filter((c) => copied.includes(c.id)).map((c) => ({ c, track: t.id })));
  if (found.length === 0) {
    useProject.setState({ notice: "The copied clips are no longer in the project" });
    return false;
  }
  const at = secondsToFlicks(usePlayback.getState().t);
  const first = Math.min(...found.map((f) => f.c.start));
  try {
    const made = session.pasteInsert(
      found.map((f) => ({ clip: f.c.id, track: f.track, start: at + (f.c.start - first) })),
      at,
    );
    useSelection.getState().selectMany(made);
    useProject.setState({ notice: `Inserted ${made.length === 1 ? "the clip" : `${made.length} clips`} at the playhead; everything after it moved later` });
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    useProject.setState({ notice: /locked/.test(msg) ? "Unlock the track to insert there" : `Could not insert: ${msg}` });
    return false;
  }
}

/** Ctrl+D: a copy of the selected clip right after it. */
export function duplicateSelected(): boolean {
  const session = useProject.getState().session;
  const ids = useSelection.getState().clips;
  if (session && ids.length > 1) {
    const all = session.view().tracks.flatMap((t) => t.clips).filter((c) => ids.includes(c.id));
    return placeMany(ids, Math.max(...all.map((c) => c.start + c.duration)));
  }
  const id = useSelection.getState().clip;
  if (!session || !id) {
    useProject.setState({ notice: "Select a clip to duplicate" });
    return false;
  }
  const clip = session.view().tracks.flatMap((t) => t.clips).find((c) => c.id === id);
  if (!clip) return false;
  return place(id, clip.start + clip.duration, "Duplicated the clip");
}

/** The clip "Paste attributes" copies from: the first copied clip still in the project. */
export function attributeSource(view: ProjectView | null): string | null {
  if (!view) return null;
  return copied.find((id) => view.tracks.some((t) => t.clips.some((c) => c.id === id))) ?? null;
}
