import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { flicksToSeconds } from "@framewright/engine-wasm";
import { sequenceOfClip } from "../player/compound";

/** What the clip right-click menu offers for `clipId` with `selected` picked and the playhead at `t` seconds. */
export interface ClipMenuState {
  /** How many clips the menu acts on (the selection, when the clip is in it). */
  count: number;
  /** The playhead is inside one of them, so Split can cut there. */
  canSplit: boolean;
  /** A video clip with sound among them. */
  canDetach: boolean;
  /** The clip is a compound clip (Open, Break apart). */
  compound: boolean;
  /** Every one is on a track that can take a compound clip (not inside a locked track). */
  canCompound: boolean;
}

export function clipMenuState(view: ProjectView, clipId: string, selected: readonly string[], t: number): ClipMenuState | null {
  const ids = new Set(selected.includes(clipId) ? selected : [clipId]);
  const found: { clip: ClipView; kind: string; locked: boolean }[] = [];
  for (const tr of view.tracks) for (const c of tr.clips) if (ids.has(c.id)) found.push({ clip: c, kind: tr.kind, locked: !!tr.locked });
  const self = found.find((f) => f.clip.id === clipId);
  if (!self) return null;
  const withSound = new Set(view.media.filter((m) => m.hasAudio).map((m) => m.id));
  const inside = (c: ClipView) => {
    const s = flicksToSeconds(c.start);
    return t > s && t < s + flicksToSeconds(c.duration);
  };
  return {
    count: found.length,
    canSplit: found.some((f) => !f.locked && inside(f.clip)),
    canDetach: found.some((f) => f.kind === "video" && withSound.has(f.clip.media) && !f.clip.title && !f.clip.freeze && !f.clip.silent),
    compound: found.length === 1 && !!sequenceOfClip(view, self.clip),
    canCompound: found.every((f) => !f.locked),
  };
}
