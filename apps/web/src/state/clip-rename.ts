import { create } from "zustand";
import type { ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

interface RenameState {
  /** The clips being named; empty when the box is closed. */
  clips: string[];
  open: (clips: string[]) => void;
  close: () => void;
}

export const useClipRename = create<RenameState>((set) => ({
  clips: [],
  open: (clips) => set({ clips }),
  close: () => set({ clips: [] }),
}));

/** The name the box starts with: the shared name of the clips, else empty. */
export function startingName(view: ProjectView, ids: readonly string[]): string {
  const want = new Set(ids);
  const found = new Set<string>();
  for (const t of view.tracks) for (const c of t.clips) if (want.has(c.id)) found.add(c.name ?? "");
  return found.size === 1 ? [...found][0]! : "";
}

/** F2: name the selected clips. */
export function renameSelected(): void {
  const sel = useSelection.getState();
  const ids = sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : [];
  if (!ids.length) {
    useProject.setState({ notice: "Select a clip to rename it" });
    return;
  }
  useClipRename.getState().open(ids);
}

/** Store the name (empty clears it) and say what happened. */
export function applyClipName(ids: readonly string[], name: string): boolean {
  const session = useProject.getState().session;
  if (!session || !ids.length) return false;
  try {
    session.setClipName(ids, name);
  } catch (e) {
    useProject.setState({ notice: `Could not rename: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
  const n = ids.length;
  const what = n === 1 ? "the clip" : `${n} clips`;
  useProject.setState({ notice: name.trim() ? `Named ${what} "${name.trim()}"` : `Cleared the name of ${what}` });
  return true;
}
