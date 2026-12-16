import { create } from "zustand";

/**
 * Audio scrubbing: hear the sound under the playhead while dragging it on
 * the ruler or stepping frames with the arrow keys. On unless turned off
 * (Shift+S); the choice is kept on this device.
 */
const KEY = "fw.audioScrub";

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export const useScrub = create<{ on: boolean; toggle: () => boolean }>((set, get) => ({
  on: load(),
  toggle: () => {
    const on = !get().on;
    try {
      localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
      /* private mode: kept for this visit */
    }
    set({ on });
    return on;
  },
}));

export function scrubOn(): boolean {
  return useScrub.getState().on;
}
