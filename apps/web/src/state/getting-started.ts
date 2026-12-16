import { create } from "zustand";
import type { ProjectView } from "@framewright/engine-wasm";

/**
 * A first-steps list for new editors, shown where the Inspector is empty:
 * each step ticks itself off as it happens, and the list goes away once all
 * are done or it is closed. Kept on this device.
 */
const HIDDEN = "fw.gettingStarted";
const EXPORTED = "fw.exportedOnce";

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function write(key: string): void {
  try {
    localStorage.setItem(key, "1");
  } catch {
    /* private mode */
  }
}

export const useGettingStarted = create<{ hidden: boolean; exported: boolean; hide: () => void; markExported: () => void }>((set) => ({
  hidden: read(HIDDEN),
  exported: read(EXPORTED),
  hide: () => {
    write(HIDDEN);
    set({ hidden: true });
  },
  markExported: () => {
    write(EXPORTED);
    set({ exported: true });
  },
}));

export interface Step {
  id: "import" | "timeline" | "title" | "export";
  label: string;
  hint: string;
  done: boolean;
}

/** The steps and whether each is done, from the project as it is. */
export function gettingStartedSteps(view: Pick<ProjectView, "media" | "tracks"> | null, exported: boolean): Step[] {
  const clips = view?.tracks.flatMap((t) => t.clips) ?? [];
  return [
    { id: "import", label: "Bring in your media", hint: "Import, drop files on the media pool, or paste a screenshot (Ctrl+V)", done: (view?.media.length ?? 0) > 0 },
    { id: "timeline", label: "Put a clip on the timeline", hint: "Double-click it in Media, or drag it down", done: clips.some((c) => !c.title && !c.adjustment) },
    { id: "title", label: "Add a title", hint: "Press T at the playhead", done: clips.some((c) => !!c.title) },
    { id: "export", label: "Export your video", hint: "Export… at the top right; Ctrl+K finds any other action", done: exported },
  ];
}
