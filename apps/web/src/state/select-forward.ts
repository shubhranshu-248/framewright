import { secondsToFlicks, type ProjectView } from "@framewright/engine-wasm";

/**
 * Select forward (Ctrl+Shift+A): every clip that starts at or after the
 * playhead, on every track that is not locked, to move the rest of the
 * edit along in one drag and make room. With Alt, only the clips that start
 * before it (select backward).
 */
export function clipsFrom(view: ProjectView, secs: number, backward = false): string[] {
  const at = secondsToFlicks(secs);
  const out: string[] = [];
  for (const t of view.tracks) {
    if (t.locked) continue;
    for (const c of t.clips) if (backward ? c.start < at : c.start >= at) out.push(c.id);
  }
  return out;
}
