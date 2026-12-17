import type { Flicks, ProjectView } from "@framewright/engine-wasm";
import { rows } from "../timeline/layout";
import { useProject } from "./project";
import { useSelection } from "./selection";

export type TrackMovePlan = { items: { clip: string; track: string; start: Flicks }[] } | { error: string };

/**
 * Move clips one track up (-1) or down (1) as drawn on the timeline, each
 * among tracks of its own kind, keeping its time. Refused when a clip has
 * no such track, the track is locked, or something is already in the way.
 */
export function trackMovePlan(view: ProjectView, ids: readonly string[], dir: -1 | 1): TrackMovePlan {
  const moving = new Set(ids);
  const order = rows(view).map((r) => r.track);
  const items: { clip: string; track: string; start: Flicks }[] = [];
  for (const t of view.tracks)
    for (const c of t.clips) {
      if (!moving.has(c.id)) continue;
      if (t.locked) return { error: `${t.name} is locked` };
      const same = order.filter((x) => x.kind === t.kind);
      const to = same[same.indexOf(t) + dir];
      if (!to) return { error: `No ${t.kind} track ${dir < 0 ? "above" : "below"} ${t.name}` };
      if (to.locked) return { error: `${to.name} is locked` };
      const end = c.start + c.duration;
      const hit = to.clips.find((o) => !moving.has(o.id) && o.start < end && o.start + o.duration > c.start);
      if (hit) return { error: `Something is in the way on ${to.name}` };
      items.push({ clip: c.id, track: to.id, start: c.start });
    }
  if (items.length === 0) return { error: "Select a clip to move to another track" };
  return { items };
}

/** Ctrl+↑ / Ctrl+↓: move the selected clips to the track above or below. */
export function moveSelectedToTrack(dir: -1 | 1): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const sel = useSelection.getState();
  const ids = sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : [];
  const plan = trackMovePlan(session.view(), ids, dir);
  if ("error" in plan) {
    useProject.setState({ notice: plan.error });
    return false;
  }
  try {
    session.moveClips(plan.items);
    useProject.setState({ notice: `Moved ${plan.items.length} clip${plan.items.length === 1 ? "" : "s"} a track ${dir < 0 ? "up" : "down"}` });
    return true;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return false;
  }
}
