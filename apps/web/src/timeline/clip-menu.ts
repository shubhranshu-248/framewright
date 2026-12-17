import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { hasOwnSound } from "../player/sound";
import { flicksToSeconds } from "@framewright/engine-wasm";
import { sequenceOfClip } from "../player/compound";
import { layoutClips } from "../state/layouts";
import { fillLength } from "../state/fit-fill";
import { throughEditAfter } from "./through-edit";
import { syncOffset } from "./sync";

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
  /** One video clip (not a photo, title or freeze frame) on an unlocked track: speed and direction can change. */
  canRetime: boolean;
  /** Its speed in thousandths (1000 = normal), and whether it plays backwards. */
  speed: number;
  reversed: boolean;
  /** The clip plays a file (not a title or adjustment clip), so "Select clips from the same file" applies. */
  hasFile: boolean;
  /** The cut after the clip changed nothing, so the two parts can join back. */
  canJoin: boolean;
  /** Some of them have sound of their own that can be muted. */
  canMute: boolean;
  /** Every one with sound is muted, so the menu offers to unmute. */
  muted: boolean;
  /** Every one is linked, so the menu offers to unlink; otherwise two or more can be linked. */
  linked: boolean;
  /** One linked clip that slid away from its picture or sound, so it can be put back in sync. */
  outOfSync: boolean;
}

export function clipMenuState(view: ProjectView, clipId: string, selected: readonly string[], t: number): ClipMenuState | null {
  const ids = new Set(selected.includes(clipId) ? selected : [clipId]);
  const found: { clip: ClipView; kind: string; locked: boolean }[] = [];
  for (const tr of view.tracks) for (const c of tr.clips) if (ids.has(c.id)) found.push({ clip: c, kind: tr.kind, locked: !!tr.locked });
  const self = found.find((f) => f.clip.id === clipId);
  if (!self) return null;
  const sound = hasOwnSound(view);
  // The clip alone, or with only its linked sound or picture: single-clip
  // actions (speed, duration, fill, join) still apply, to the clicked clip.
  const alone = found.every((f) => f.clip.id === clipId || (!!self.clip.link && f.clip.link === self.clip.link));
  const inside = (c: ClipView) => {
    const s = flicksToSeconds(c.start);
    return t > s && t < s + flicksToSeconds(c.duration);
  };
  return {
    count: found.length,
    off: found.every((f) => !!f.clip.disabled),
    canSplit: found.some((f) => !f.locked && inside(f.clip)),
    canDetach: found.some((f) => f.kind === "video" && sound(f.clip)),
    compound: alone && !!sequenceOfClip(view, self.clip),
    canCompound: found.every((f) => !f.locked),
    canArrange: layoutClips(view, [...ids]) !== null,
    canFill: alone && !self.locked && fillLength(view, clipId) !== null,
    canRetime: alone && !self.locked && retimable(view, self.clip),
    speed: self.clip.speed ?? 1000,
    reversed: !!self.clip.reversed,
    hasFile: !self.clip.title && !self.clip.adjustment && !!self.clip.media,
    canJoin: alone && !!throughEditAfter(view, clipId),
    canMute: found.some((f) => !f.locked && sound(f.clip)),
    muted: found.filter((f) => !f.locked && sound(f.clip)).every((f) => !!f.clip.muted),
    linked: found.every((f) => !!f.clip.link),
    outOfSync: found.length === 1 && !self.locked && !!syncOffset(view, clipId),
  };
}

/** A clip whose speed and direction can change: moving pictures from a file. */
function retimable(view: ProjectView, c: ClipView): boolean {
  if (c.title || c.freeze || c.adjustment) return false;
  const m = view.media.find((x) => x.id === c.media);
  return !!m && !m.still && !m.fingerprint.startsWith("seq:") && (m.hasVideo || m.hasAudio);
}

/** Speeds the clip menu offers, in thousandths. */
export const MENU_SPEEDS: readonly number[] = [250, 500, 1000, 1500, 2000, 4000];
