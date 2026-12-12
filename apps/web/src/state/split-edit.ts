import { flicksToSeconds, secondsToFlicks, type ClipView, type ProjectView } from "@framewright/engine-wasm";

/** Offsets offered for a J or L cut, seconds. */
export const SPLIT_STEPS = [0.5, 1, 2] as const;

export type SplitKind = "j" | "l";

/**
 * Longest J and L cut, in seconds, between `left` and `right` (neighbours
 * on one video track): an L cut needs the left clip's media to run on and
 * leaves the right clip some sound; a J cut needs media before the right
 * clip and leaves the left clip some sound. Zero when one is impossible.
 */
export function splitLimits(view: ProjectView, left: ClipView, right: ClipView): { j: number; l: number } {
  const plain = (c: ClipView) => (c.speed ?? 1000) === 1000 && !c.reversed && !c.silent && !c.title && !c.freeze && !c.adjustment;
  const sound = (c: ClipView) => view.media.find((m) => m.id === c.media);
  const lm = sound(left);
  const rm = sound(right);
  if (!plain(left) || !plain(right) || !lm?.hasAudio || !rm?.hasAudio || left.start + left.duration !== right.start) return { j: 0, l: 0 };
  // One flick short of the whole clip, so the shortened sound keeps some length.
  const l = Math.min(lm.duration - (left.sourceIn + left.duration), right.duration - 1);
  const j = Math.min(right.sourceIn, left.duration - 1);
  return { j: Math.max(0, flicksToSeconds(j)), l: Math.max(0, flicksToSeconds(l)) };
}

/** The neighbours a clip has on its track: the clip ending where it starts, and the one starting where it ends. */
export function neighbours(view: ProjectView, clip: ClipView): { before: ClipView | null; after: ClipView | null } {
  for (const t of view.tracks) {
    if (!t.clips.some((c) => c.id === clip.id)) continue;
    return {
      before: t.clips.find((c) => c.start + c.duration === clip.start) ?? null,
      after: t.clips.find((c) => c.start === clip.start + clip.duration) ?? null,
    };
  }
  return { before: null, after: null };
}

/** The signed offset the engine takes: positive for an L cut, negative for a J cut. */
export function splitOffset(kind: SplitKind, secs: number): number {
  const f = secondsToFlicks(secs);
  return kind === "l" ? f : -f;
}
