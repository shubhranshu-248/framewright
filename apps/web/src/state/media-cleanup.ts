import type { MediaView, ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";

/**
 * Tidy the media pool: take out every file no clip uses, on the main
 * timeline or inside a compound clip or another timeline. Compound clips and
 * timelines themselves stay. The files on disk are not touched, and Undo
 * brings the media back.
 */

/** Media no clip anywhere uses, that can go. */
export function removableMedia(view: ProjectView): MediaView[] {
  const used = new Set<string>();
  for (const t of [...view.tracks, ...(view.sequences ?? []).flatMap((s) => s.tracks)]) for (const c of t.clips) if (c.media) used.add(c.media);
  return view.media.filter((m) => !used.has(m.id) && !m.fingerprint.startsWith("seq:"));
}

export function removeUnusedMedia(): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const gone = removableMedia(session.view());
  if (!gone.length) {
    useProject.setState({ notice: "Every file in the project is on the timeline" });
    return 0;
  }
  try {
    const n = session.removeMediaMany(gone.map((m) => m.id));
    useProject.setState({ notice: `Removed ${n} unused file${n === 1 ? "" : "s"} from the project (the files on disk stay). Ctrl+Z brings them back.` });
    return n;
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
    return 0;
  }
}
