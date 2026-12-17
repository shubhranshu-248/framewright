import { create } from "zustand";

/**
 * Snapping: dragged clips and edges stick to the playhead, markers, beats and
 * other clips' edges when they come near. On by default; turning it off lets
 * a clip land on any frame. Kept on this device.
 */
const KEY = "fw.snap";

export function storedSnapping(read: () => string | null = () => localStorage.getItem(KEY)): boolean {
  try {
    return read() !== "0";
  } catch {
    return true;
  }
}

export const useSnapping = create<{ on: boolean; set: (on: boolean) => void; toggle: () => boolean }>((set, get) => ({
  on: storedSnapping(),
  set: (on) => {
    try {
      localStorage.setItem(KEY, on ? "1" : "0");
    } catch {
      /* private mode: keep it for this session only */
    }
    set({ on });
  },
  toggle: () => {
    const on = !get().on;
    get().set(on);
    return on;
  },
}));

/** The times an edge may stick to: none with snapping off. */
export function liveSnapTargets(targets: () => number[]): number[] {
  return useSnapping.getState().on ? targets() : [];
}
