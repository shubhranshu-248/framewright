import { create } from "zustand";

/**
 * Magnetic timeline: dragging a clip inserts it (the clips after make room
 * and its old place closes up), Delete closes the gap, and edge drags ripple.
 * Off, clips move freely and leave gaps. Kept on this device.
 */
const KEY = "fw.magnetic";

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export const useMagnetic = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({
  on: stored(),
  set: (on) => {
    try {
      localStorage.setItem(KEY, on ? "1" : "0");
    } catch {
      /* private mode: keep it for this session only */
    }
    set({ on });
  },
}));

/** Where a clip dropped at `at` lands among `clips` ({start, end} in seconds): out of any clip, to its nearer edge. Mirrors the engine. */
export function magneticSlot(clips: readonly { start: number; end: number }[], at: number): number {
  const t = Math.max(0, at);
  for (const c of clips) if (c.start < t && t < c.end) return t - c.start < c.end - t ? c.start : c.end;
  return t;
}

/** The other clips of a track as they sit once `moving` has left it (later ones close up). */
export function closedUp(clips: readonly { id: string; start: number; end: number }[], moving: { id: string; start: number; end: number } | null): { start: number; end: number }[] {
  const len = moving ? moving.end - moving.start : 0;
  return clips
    .filter((c) => c.id !== moving?.id)
    .map((c) => (moving && c.start >= moving.end ? { start: c.start - len, end: c.end - len } : { start: c.start, end: c.end }));
}
