import { create } from "zustand";
import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { timelineEnd } from "../player/resolve";
import { useProject } from "./project";
import { useSelection } from "./selection";

/** Loop playback (Ctrl+/): view state, shared by every viewer. */
export const useLoop = create<{ on: boolean; toggle: () => void }>((set, get) => ({
  on: false,
  toggle: () => set({ on: !get().on }),
}));

/**
 * The range a loop repeats, seconds: the selected clips from the first one's
 * start to the last one's end, or the whole timeline when nothing is
 * selected. Null when there is nothing to loop.
 */
export function loopRange(view: ProjectView | null, selected: readonly string[]): readonly [number, number] | null {
  if (!view) return null;
  const sel = new Set(selected);
  const clips = view.tracks.flatMap((t) => t.clips).filter((c) => sel.has(c.id));
  if (clips.length) {
    const start = Math.min(...clips.map((c) => flicksToSeconds(c.start)));
    const end = Math.max(...clips.map((c) => flicksToSeconds(c.start + c.duration)));
    return end > start ? [start, end] : null;
  }
  const end = timelineEnd(view);
  return end > 0 ? [0, end] : null;
}

/** The loop now, or null when looping is off. */
export function currentLoop(): readonly [number, number] | null {
  if (!useLoop.getState().on) return null;
  return loopRange(useProject.getState().session?.view() ?? null, useSelection.getState().clips);
}

/** Safe-area guides over the program viewer; remembered on this device. */
export const useGuides = create<{ on: boolean; toggle: () => void }>((set, get) => ({
  on: typeof localStorage !== "undefined" && localStorage.getItem("fw.guides") === "1",
  toggle: () => {
    const on = !get().on;
    try {
      localStorage.setItem("fw.guides", on ? "1" : "0");
    } catch {
      // Private mode: the switch still works for this session.
    }
    set({ on });
  },
}));

/** Full screen for the program viewer on the page showing (Ctrl+F); Esc leaves. */
export function toggleViewerFullscreen(): void {
  if (document.fullscreenElement) {
    void document.exitFullscreen();
    return;
  }
  const el = [...document.querySelectorAll<HTMLElement>(".viewer--program")].find((e) => e.offsetParent !== null);
  void el?.requestFullscreen?.().catch(() => undefined);
}
