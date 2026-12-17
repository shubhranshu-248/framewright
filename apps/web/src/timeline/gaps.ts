import type { TrackView } from "@framewright/engine-wasm";

/** Moves that pack a track's clips end to end from zero, closing every gap; only clips that move are listed. */
export function closeGapsPlan(track: Pick<TrackView, "id" | "clips">): { clip: string; track: string; start: number }[] {
  let at = 0;
  const out: { clip: string; track: string; start: number }[] = [];
  for (const c of [...track.clips].sort((a, b) => a.start - b.start)) {
    if (c.start !== at) out.push({ clip: c.id, track: track.id, start: at });
    at += c.duration;
  }
  return out;
}

/** An empty stretch of a track between two clips (or before the first), in flicks. */
export interface Gap {
  track: string;
  from: number;
  to: number;
}

/**
 * The gap on `track` at flicks `at`: from the end of the clip before (or the
 * start of the timeline) to the start of the next clip. Space after the last
 * clip is not a gap: nothing follows to close it up.
 */
export function gapAt(track: Pick<TrackView, "id" | "clips">, at: number): Gap | null {
  let from = 0;
  for (const c of [...track.clips].sort((a, b) => a.start - b.start)) {
    if (at < c.start) return c.start > from && at >= from ? { track: track.id, from, to: c.start } : null;
    from = Math.max(from, c.start + c.duration);
  }
  return null;
}

/** Whether `gap` is still exactly an empty stretch of its track in `tracks` (edits may have filled or moved it). */
export function gapStillThere(tracks: readonly Pick<TrackView, "id" | "clips">[], gap: Gap): boolean {
  const t = tracks.find((x) => x.id === gap.track);
  const now = t ? gapAt(t, gap.from) : null;
  return !!now && now.from === gap.from && now.to === gap.to;
}

/** Moves that close `gap`: every clip on its track after it slides earlier by the gap's length. */
export function closeGapPlan(track: Pick<TrackView, "id" | "clips">, gap: Gap): { clip: string; track: string; start: number }[] {
  const len = gap.to - gap.from;
  return track.clips.filter((c) => c.start >= gap.to).map((c) => ({ clip: c.id, track: track.id, start: c.start - len }));
}
