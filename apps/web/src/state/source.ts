import { create } from "zustand";

/** The media shown in the Source viewer, with its In and Out marks (seconds into the file). */
interface SourceState {
  media: string | null;
  markIn: number | null;
  markOut: number | null;
  show: (media: string | null) => void;
  mark: (which: "in" | "out", secs: number | null) => void;
}

export const useSource = create<SourceState>((set, get) => ({
  media: null,
  markIn: null,
  markOut: null,
  show: (media) => {
    if (get().media !== media) set({ media, markIn: null, markOut: null });
  },
  mark: (which, secs) => set(which === "in" ? { markIn: secs } : { markOut: secs }),
}));

/** The marked range, clamped to the file; the whole file when unmarked. */
export function markedRange(markIn: number | null, markOut: number | null, length: number): { from: number; to: number } {
  const from = Math.max(0, Math.min(markIn ?? 0, length));
  const to = Math.max(0, Math.min(markOut ?? length, length));
  return to > from ? { from, to } : { from: 0, to: length };
}
