import { create } from "zustand";

/**
 * Timeline selection (view state, not project data): the selected clips,
 * the one the Inspector shows (`clip`, the last one picked), and the target
 * track that double-clicked media goes onto.
 */
interface Selection {
  clip: string | null;
  /** Every selected clip, `clip` included. */
  clips: string[];
  track: string | null;
  select: (clip: string | null) => void;
  /** Shift or Ctrl+click: add a clip to the selection, or take it out. */
  toggle: (clip: string) => void;
  selectMany: (clips: string[]) => void;
  target: (track: string | null) => void;
}

export const useSelection = create<Selection>((set, get) => ({
  clip: null,
  clips: [],
  track: null,
  select: (clip) => set({ clip, clips: clip ? [clip] : [] }),
  toggle: (clip) => {
    const { clips } = get();
    if (clips.includes(clip)) {
      const rest = clips.filter((c) => c !== clip);
      set({ clips: rest, clip: rest[rest.length - 1] ?? null });
    } else set({ clips: [...clips, clip], clip });
  },
  selectMany: (clips) => set({ clips, clip: clips[clips.length - 1] ?? null }),
  target: (track) => set({ track }),
}));
