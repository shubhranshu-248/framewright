import { create } from "zustand";
import type { Player, PlayerState } from "./player";

/** Playhead state for the UI; the Player owns the truth and pushes here. */
export const usePlayback = create<PlayerState>(() => ({ t: 0, playing: false, proxy: false, offline: false, renderer: null, rate: 0 }));

let current: Player | null = null;

export function attachPlayer(p: Player): () => void {
  current = p;
  // Read by the E2E playback check, like __fwPageSwitchSamples.
  (globalThis as { __fwPlayer?: Player }).__fwPlayer = p;
  const off = p.subscribe((s) => usePlayback.setState(s));
  return () => {
    off();
    if (current === p) current = null;
    const g = globalThis as { __fwPlayer?: Player };
    if (g.__fwPlayer === p) delete g.__fwPlayer;
  };
}

export function player(): Player | null {
  return current;
}
