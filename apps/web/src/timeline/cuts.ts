import type { ClipView, ProjectView } from "@framewright/engine-wasm";

/**
 * The cuts a transition can go on: clips with another clip right before
 * them on the same video track. With several clips selected, only those;
 * otherwise every cut on `clip`'s track. The length is kept within both
 * clips at each cut.
 */
export function cutsFor(view: Pick<ProjectView, "tracks">, clip: string, selected: readonly string[], length: number): { clip: string; length: number }[] {
  const pick = selected.length > 1 ? new Set(selected) : null;
  const out: { clip: string; length: number }[] = [];
  for (const t of view.tracks) {
    if (t.kind !== "video") continue;
    if (!pick && !t.clips.some((c) => c.id === clip)) continue;
    const sorted = [...t.clips].sort((a, b) => a.start - b.start);
    sorted.forEach((c: ClipView, i) => {
      const prev = sorted[i - 1];
      if (!prev || prev.start + prev.duration !== c.start) return;
      if (pick && !pick.has(c.id)) return;
      out.push({ clip: c.id, length: Math.min(length, c.duration, prev.duration) });
    });
  }
  return out;
}
