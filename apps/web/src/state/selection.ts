import { create } from "zustand";

/**
 * Timeline selection (view state, not project data): the selected clip, and
 * the target track that double-clicked media goes onto.
 */
interface Selection {
  clip: string | null;
  track: string | null;
  select: (clip: string | null) => void;
  target: (track: string | null) => void;
}

export const useSelection = create<Selection>((set) => ({
  clip: null,
  track: null,
  select: (clip) => set({ clip }),
  target: (track) => set({ track }),
}));
