import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { hasOwnSound } from "../player/sound";
import { flicksToSeconds } from "@framewright/engine-wasm";
import { sequenceOfClip } from "../player/compound";
import { layoutClips } from "../state/layouts";
import { fillLength } from "../state/fit-fill";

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
  /** 2 to 9 picture clips on unlocked video tracks, which a layout (side by side, grid) can show together. */
  canArrange: boolean;
  /** One clip with a gap after it on its track, which it can be sped to fill. */
  canFill: boolean;
  /** Every one is switched off, so the menu offers to switch them back on. */
  off: boolean;
}

export function clipMenuState(view: ProjectView, clipId: string, selected: readonly string[], t: number): ClipMenuState | null {
  const ids = new Set(selected.includes(clipId) ? selected : [clipId]);
  const found: { clip: ClipView; kind: string; locked: boolean }[] = [];
  for (const tr of view.tracks) for (const c of tr.clips) if (ids.has(c.id)) found.push({ clip: c, kind: tr.kind, locked: !!tr.locked });
  const self = found.find((f) => f.clip.id === clipId);
  if (!self) return null;
  const sound = hasOwnSound(view);
  const inside = (c: ClipView) => {
    const s = flicksToSeconds(c.start);
    return t > s && t < s + flicksToSeconds(c.duration);
  };
  return {
    count: found.length,
    off: found.every((f) => !!f.clip.disabled),
    canSplit: found.some((f) => !f.locked && inside(f.clip)),
    canDetach: found.some((f) => f.kind === "video" && sound(f.clip)),
    compound: found.length === 1 && !!sequenceOfClip(view, self.clip),
    canCompound: found.every((f) => !f.locked),
    canArrange: layoutClips(view, [...ids]) !== null,
    canFill: found.length === 1 && !self.locked && fillLength(view, clipId) !== null,
  };
}
