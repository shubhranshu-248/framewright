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
