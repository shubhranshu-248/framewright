import { create } from "zustand";
import type { Viewport } from "../timeline/layout";

/**
 * The timeline's zoom and scroll, outliving page switches like the rest of
 * the edit page, and the width of its lanes, so controls outside the
 * timeline (the zoom slider, zoom to selection) can fit things into view.
 */
export const useTimelineViewport = create<Viewport & { width: number; set: (vp: Viewport) => void; setWidth: (w: number) => void }>((set) => ({
  pxPerSec: 24,
  scroll: 0,
  width: 0,
  set: (vp) => set({ pxPerSec: vp.pxPerSec, scroll: vp.scroll }),
  setWidth: (width) => set({ width }),
}));
