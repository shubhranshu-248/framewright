import type { ClipView, Flicks, ProjectView } from "@framewright/engine-wasm";

/** How many beats each clip can last when cutting to the beat. */
export const BEAT_STEPS: readonly { every: number; label: string }[] = [
  { every: 1, label: "Every beat" },
  { every: 2, label: "Every 2 beats" },
  { every: 4, label: "Every 4 beats (a bar)" },
  { every: 8, label: "Every 8 beats" },
];

export interface BeatCutClip {
  id: string;
  start: Flicks;
  duration: Flicks;
  /** Longest this clip can last on the timeline (its source left), or Infinity. */
  max: number;
}

/**
 * New places for `clips` (in timeline order) so that each starts on a beat
 * and lasts `every` beats: the first moves to the first beat at or after
 * where it starts, and each next one starts where the last ends. A clip too
 * short for its beats takes fewer (down to one); too short even for one, it
 * keeps all it has and the next clip waits for the following beat. Clips
 * beyond the last beat follow on back to back at their own lengths.
 */
export function beatCutPlan(clips: readonly BeatCutClip[], beats: readonly Flicks[], every: number): { clip: string; start: Flicks; duration: Flicks }[] {
  if (!clips.length || every < 1) return [];
  const out: { clip: string; start: Flicks; duration: Flicks }[] = [];
  let i = beats.findIndex((b) => b >= clips[0]!.start);
  if (i < 0) return [];
  let cursor = beats[i]!;
  for (const c of clips) {
    if (i >= 0 && i + 1 < beats.length) {
      const at = beats[i]!;
      let n = Math.min(every, beats.length - 1 - i);
      while (n > 1 && beats[i + n]! - at > c.max) n--;
      const span = beats[i + n]! - at;
      if (span <= c.max) {
        out.push({ clip: c.id, start: at, duration: span });
        i += n;
        cursor = at + span;
        continue;
      }
      // Too short for even one beat: keep it whole, wait for the next beat.
      out.push({ clip: c.id, start: at, duration: Math.floor(c.max) });
      cursor = at + Math.floor(c.max);
      const next = beats.findIndex((b) => b >= cursor);
      i = next;
      if (next >= 0) cursor = beats[next]!;
      continue;
    }
    out.push({ clip: c.id, start: cursor, duration: c.duration });
    cursor += c.duration;
    i = -1;
  }
  return out;
}

/** The clips to cut: the selected ones on `clip`'s track, or (one selected) it and every later clip there. */
export function beatCutClips(view: ProjectView, clip: ClipView, selected: readonly string[]): BeatCutClip[] {
  const track = view.tracks.find((t) => t.clips.some((c) => c.id === clip.id));
  if (!track) return [];
  const pick = selected.length > 1 ? track.clips.filter((c) => selected.includes(c.id)) : track.clips.filter((c) => c.start >= clip.start);
  return [...pick]
    .sort((a, b) => a.start - b.start)
    .map((c) => {
      const media = view.media.find((m) => m.id === c.media);
      const unlimited = !media || c.title || c.freeze || c.adjustment || media.still;
      const left = unlimited ? Infinity : ((media.duration - c.sourceIn) * 1000) / (c.speed ?? 1000);
      return { id: c.id, start: c.start, duration: c.duration, max: Math.floor(left) };
    });
}
