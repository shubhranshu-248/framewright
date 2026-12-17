import { create } from "zustand";
import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { titleLabel } from "../timeline/draw";

export const useFindClip = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

export interface FoundClip {
  id: string;
  track: string;
  /** What the timeline shows on the clip. */
  label: string;
  /** The file, when the label is a name of the editor's own. */
  file: string;
  start: number;
  end: number;
}

/** Every clip on the timeline, in time order, with the words to search. */
export function clipIndex(view: ProjectView): FoundClip[] {
  const files = new Map(view.media.map((m) => [m.id, m.name]));
  const out: FoundClip[] = [];
  for (const t of view.tracks)
    for (const c of t.clips) {
      const file = c.title || c.adjustment ? "" : (files.get(c.media) ?? "");
      const own = c.title ? titleLabel(c.title) : c.adjustment ? "Adjustment" : file || "clip";
      out.push({
        id: c.id,
        track: t.name,
        label: c.name || own,
        file: c.name ? own : "",
        start: flicksToSeconds(c.start),
        end: flicksToSeconds(c.start + c.duration),
      });
    }
  return out.sort((a, b) => a.start - b.start || a.track.localeCompare(b.track));
}

/** Clips whose name, file, title text or track contain every word typed (any case). */
export function findClips(list: readonly FoundClip[], query: string): FoundClip[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...list];
  return list.filter((c) => {
    const hay = `${c.label} ${c.file} ${c.track}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
