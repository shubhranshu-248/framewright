import { FLICKS_PER_SECOND, type ClipView, type ProjectView } from "@framewright/engine-wasm";

/** Where media time 0 of `c` would sit on the timeline (flicks), at its speed. */
function anchor(c: ClipView): number {
  return c.start - (c.sourceIn * 1000) / (c.speed ?? 1000);
}

/** The clip linked to `c` that plays the same file at the same speed and direction, if any. */
export function syncPartner(view: Pick<ProjectView, "tracks">, c: ClipView): ClipView | null {
  if (!c.link || c.title || c.adjustment || c.freeze || !c.media) return null;
  for (const t of view.tracks)
    for (const o of t.clips)
      if (o.id !== c.id && o.link === c.link && o.media === c.media && !o.freeze && (o.speed ?? 1000) === (c.speed ?? 1000) && !!o.reversed === !!c.reversed) return o;
  return null;
}

/**
 * How far (flicks) `clipId` has to move to be back in sync with its linked
 * partner (picture with its own detached sound): 0 when in sync, null when
 * it has no such partner. Under half a frame counts as in sync.
 */
export function syncOffset(view: ProjectView, clipId: string): number | null {
  const c = view.tracks.flatMap((t) => t.clips).find((x) => x.id === clipId);
  const p = c && syncPartner(view, c);
  if (!c || !p) return null;
  const off = anchor(p) - anchor(c);
  const half = (FLICKS_PER_SECOND * view.fpsDen) / view.fpsNum / 2;
  return Math.abs(off) < half ? 0 : Math.round(off);
}

/** "+12f" / "-3f": how many frames the clip sits after (+) or before (-) its partner. */
export function syncText(view: Pick<ProjectView, "fpsNum" | "fpsDen">, offset: number): string {
  const frames = Math.round((-offset * view.fpsNum) / (FLICKS_PER_SECOND * view.fpsDen));
  return `${frames > 0 ? "+" : ""}${frames}f`;
}

/** Every linked clip that is out of sync, with its offset (as `syncOffset`); one pass for drawing. */
export function syncOffsets(view: ProjectView): Map<string, number> {
  const out = new Map<string, number>();
  const groups = new Map<string, ClipView[]>();
  for (const t of view.tracks) for (const c of t.clips) if (c.link) groups.set(c.link, [...(groups.get(c.link) ?? []), c]);
  const half = (FLICKS_PER_SECOND * view.fpsDen) / view.fpsNum / 2;
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const sub = { tracks: [{ clips: members }] } as unknown as Pick<ProjectView, "tracks">;
    for (const c of members) {
      const p = syncPartner(sub, c);
      if (!p) continue;
      const off = anchor(p) - anchor(c);
      if (Math.abs(off) >= half) out.set(c.id, Math.round(off));
    }
  }
  return out;
}
