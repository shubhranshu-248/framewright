import type { ClipView, ProjectView } from "@framewright/engine-wasm";

type Part = Pick<ClipView, "media" | "start" | "duration" | "sourceIn" | "speed" | "reversed" | "freeze" | "title" | "adjustment">;

/**
 * Whether `b` carries straight on from `a`: the same file, touching, at one
 * speed and direction, with `b`'s media starting where `a`'s ends. Such a
 * cut (a "through edit", left by a split) changes nothing on screen and can
 * be joined back. Mirrors the engine's check.
 */
export function isThroughEdit(a: Part, b: Part): boolean {
  if (a.title || b.title || a.adjustment || b.adjustment || a.freeze || b.freeze || !a.media) return false;
  const speed = a.speed ?? 1000;
  // BigInt: an hour of flicks times a 10x speed is past exact float range.
  return (
    a.media === b.media &&
    b.start === a.start + a.duration &&
    speed === (b.speed ?? 1000) &&
    !!a.reversed === !!b.reversed &&
    b.sourceIn === a.sourceIn + Number((BigInt(a.duration) * BigInt(speed)) / 1000n)
  );
}

/** The clip after `id` on its track when the cut between them is a through edit, else null. */
export function throughEditAfter(view: Pick<ProjectView, "tracks">, id: string): ClipView | null {
  for (const t of view.tracks) {
    const a = t.clips.find((c) => c.id === id);
    if (!a) continue;
    if (t.locked) return null;
    const b = t.clips.find((c) => c.id !== a.id && c.start === a.start + a.duration);
    return b && isThroughEdit(a, b) ? b : null;
  }
  return null;
}

/**
 * The first clip of the through edit nearest to `at` (flicks) within
 * `within` flicks, top video track first: what Alt+J joins when no clip is
 * selected.
 */
export function throughEditNear(view: Pick<ProjectView, "tracks">, at: number, within: number): ClipView | null {
  const order = [...view.tracks.filter((t) => t.kind === "video").reverse(), ...view.tracks.filter((t) => t.kind === "audio")];
  let best: { clip: ClipView; d: number } | null = null;
  for (const t of order) {
    if (t.locked) continue;
    for (const a of t.clips) {
      const d = Math.abs(a.start + a.duration - at);
      if (d > within || (best && d >= best.d)) continue;
      const b = t.clips.find((c) => c.id !== a.id && c.start === a.start + a.duration);
      if (b && isThroughEdit(a, b)) best = { clip: a, d };
    }
  }
  return best?.clip ?? null;
}
