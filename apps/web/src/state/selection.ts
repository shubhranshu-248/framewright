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

/** Adds clips that go with the picked ones (linked clips); set by state/link. */
let expand: (ids: readonly string[]) => string[] = (ids) => [...ids];

export function setSelectionExpander(fn: (ids: readonly string[]) => string[]): void {
  expand = fn;
}

export const useSelection = create<Selection>((set, get) => ({
  clip: null,
  clips: [],
  track: null,
  select: (clip) => set({ clip, clips: clip ? expand([clip]) : [] }),
  toggle: (clip) => {
    const { clips } = get();
    const group = expand([clip]);
    if (clips.includes(clip)) {
      const rest = clips.filter((c) => !group.includes(c));
      set({ clips: rest, clip: rest[rest.length - 1] ?? null });
    } else set({ clips: [...clips, ...group.filter((c) => !clips.includes(c))], clip });
  },
  selectMany: (clips) => {
    const all = expand(clips);
    set({ clips: all, clip: clips[clips.length - 1] ?? null });
  },
  target: (track) => set({ track }),
}));
