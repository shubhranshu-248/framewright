import { create } from "zustand";
import type { ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { setSelectionExpander, useSelection } from "./selection";

/**
 * Linked clips (a video clip and its detached sound, or clips linked with
 * Ctrl+L) are picked together, so a click, a drag, Delete or a nudge keeps
 * them in sync. Linked selection can be turned off (kept on this device) to
 * pick one part alone, as in other editors.
 */
const KEY = "fw.linkedSel";

export function storedLinkedSelection(read: () => string | null = () => localStorage.getItem(KEY)): boolean {
  try {
    return read() !== "0";
  } catch {
    return true;
  }
}

export const useLinkedSelection = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({
  on: storedLinkedSelection(),
  set: (on) => {
    try {
      localStorage.setItem(KEY, on ? "1" : "0");
    } catch {
      /* private mode: keep it for this session only */
    }
    set({ on });
  },
}));

/** `ids` plus every clip linked to one of them, in the order given, then timeline order. */
export function withLinked(view: Pick<ProjectView, "tracks">, ids: readonly string[]): string[] {
  const all = view.tracks.flatMap((t) => t.clips);
  const links = new Set(all.filter((c) => ids.includes(c.id) && c.link).map((c) => c.link!));
  if (!links.size) return [...ids];
  const out = [...ids];
  for (const c of all) if (c.link && links.has(c.link) && !out.includes(c.id)) out.push(c.id);
  return out;
}

setSelectionExpander((ids) => {
  const view = useProject.getState().session?.view();
  return view && useLinkedSelection.getState().on ? withLinked(view, ids) : [...ids];
});

/**
 * Ctrl+L: unlink the selected clips when every one is linked; otherwise
 * link them (two or more) into one group.
 */
export function toggleLinkSelected(clipId?: string): boolean {
  const { session } = useProject.getState();
  const view = session?.view();
  if (!session || !view) return false;
  const sel = useSelection.getState().clips;
  const ids = clipId && !sel.includes(clipId) ? [clipId] : sel;
  const clips = view.tracks.flatMap((t) => t.clips).filter((c) => ids.includes(c.id));
  try {
    if (clips.length && clips.every((c) => c.link)) {
      const n = session.unlinkClips(ids);
      useProject.setState({ notice: `Unlinked ${n} clips: each now moves on its own` });
      return true;
    }
    if (ids.length < 2) {
      useProject.setState({ notice: "Select two or more clips to link them" });
      return false;
    }
    session.linkClips(ids);
    useProject.setState({ notice: `Linked ${ids.length} clips: they are picked and moved together` });
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
