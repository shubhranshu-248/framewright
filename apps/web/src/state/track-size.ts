import { create } from "zustand";
import { ROW_SIZES, setRowHeight, type RowSize } from "../timeline/layout";

/**
 * Track size on the timeline: small rows to see many tracks at once, big
 * ones to read thumbnails and waveforms. Kept on this device.
 */

const KEY = "fw.trackSize";

function load(): RowSize {
  try {
    const v = localStorage.getItem(KEY);
    return v && v in ROW_SIZES ? (v as RowSize) : "medium";
  } catch {
    return "medium";
  }
}

export const TRACK_SIZE_NAMES: Record<RowSize, string> = { small: "Small", medium: "Medium", large: "Large", huge: "Huge" };

export const useTrackSize = create<{ size: RowSize; set: (s: RowSize) => void }>((set) => {
  const size = load();
  setRowHeight(ROW_SIZES[size]);
  return {
    size,
    set: (s) => {
      setRowHeight(ROW_SIZES[s]);
      set({ size: s });
      try {
        localStorage.setItem(KEY, s);
      } catch {
        // Private mode: lasts this session.
      }
    },
  };
});

/** One step bigger (+1) or smaller (-1), staying within the sizes. */
export function stepTrackSize(dir: 1 | -1): void {
  const order = Object.keys(ROW_SIZES) as RowSize[];
  const i = order.indexOf(useTrackSize.getState().size);
  useTrackSize.getState().set(order[Math.max(0, Math.min(order.length - 1, i + dir))]!);
}
