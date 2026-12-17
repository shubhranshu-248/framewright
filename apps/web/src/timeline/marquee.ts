import type { ProjectView } from "@framewright/engine-wasm";
import { rows, secsAt, span, type Viewport } from "./layout";

/** A box dragged on the timeline, in canvas pixels (any corner order). */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The box with its corners sorted: left, top, right, bottom. */
export function normBox(b: Box): Box {
  return { x0: Math.min(b.x0, b.x1), y0: Math.min(b.y0, b.y1), x1: Math.max(b.x0, b.x1), y1: Math.max(b.y0, b.y1) };
}

/**
 * Clips the box touches, top row first and in time order within a row.
 * A clip counts when any part of it is inside the box. Clips on locked
 * tracks are left out, as a click on them selects nothing either.
 */
export function clipsInBox(view: ProjectView, vp: Viewport, box: Box): string[] {
  const b = normBox(box);
  const t0 = secsAt(vp, b.x0);
  const t1 = secsAt(vp, b.x1);
  const out: string[] = [];
  for (const row of rows(view)) {
    if (row.track.locked) continue;
    if (row.y + row.h <= b.y0 || row.y >= b.y1) continue;
    const hits = row.track.clips.filter((c) => {
      const s = span(c);
      return s.end > t0 && s.start < t1;
    });
    hits.sort((a, z) => a.start - z.start);
    for (const c of hits) out.push(c.id);
  }
  return out;
}

/**
 * The selection while a box is dragged: with Shift, Ctrl or Cmd held the
 * boxed clips are added to the clips selected before, otherwise they replace
 * them.
 */
export function boxSelection(before: readonly string[], boxed: readonly string[], add: boolean): string[] {
  if (!add) return [...boxed];
  const out = [...before];
  for (const id of boxed) if (!out.includes(id)) out.push(id);
  return out;
}
