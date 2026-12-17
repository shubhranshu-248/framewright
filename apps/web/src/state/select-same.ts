import type { ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Every clip on the timeline that plays the same file as the clips in
 * `ids` (their detached sound included), on tracks that are not locked,
 * in timeline order. Titles, colour mattes and adjustment clips have no
 * file of their own and match nothing.
 */
export function sameFileClips(view: ProjectView, ids: readonly string[]): string[] {
  const pick = new Set(ids);
  const media = new Set<string>();
  for (const t of view.tracks) for (const c of t.clips) if (pick.has(c.id) && !c.title && !c.adjustment && c.media) media.add(c.media);
  if (!media.size) return [];
  const found: { id: string; start: number; track: number }[] = [];
  view.tracks.forEach((t, track) => {
    if (t.locked) return;
    for (const c of t.clips) if (media.has(c.media) && !c.title && !c.adjustment) found.push({ id: c.id, start: c.start, track });
  });
  return found.sort((a, b) => a.start - b.start || a.track - b.track).map((f) => f.id);
}

/** Alt+A: select every clip from the same file as the selected clips. */
export function selectSameFile(): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const sel = useSelection.getState();
  const from = sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : [];
  if (!from.length) {
    useProject.setState({ notice: "Select a clip, then press Alt+A to select every clip from the same file" });
    return 0;
  }
  const view = session.view();
  const ids = sameFileClips(view, from);
  if (!ids.length) {
    useProject.setState({ notice: "Titles and adjustment clips have no file to match" });
    return 0;
  }
  useSelection.getState().selectMany(ids);
  const files = new Set(view.tracks.flatMap((t) => t.clips).filter((c) => ids.includes(c.id)).map((c) => c.media)).size;
  useProject.setState({ notice: `Selected ${ids.length} clip${ids.length === 1 ? "" : "s"} from ${files === 1 ? "the same file" : `the same ${files} files`}` });
  return ids.length;
}
