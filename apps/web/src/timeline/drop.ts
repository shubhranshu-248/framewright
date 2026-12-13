import type { Flicks, ProjectView, TrackKind, TrackView } from "@framewright/engine-wasm";

/** Drag-data type of a media pool item (its media id). */
export const MEDIA_DRAG_TYPE = "application/x-framewright-media";

export interface DropPlan {
  /** Track to place on, or null for a new track of `kind`. */
  track: string | null;
  kind: TrackKind;
  start: Flicks;
  duration: Flicks;
}

const free = (t: TrackView, start: number, end: number) => !t.locked && t.clips.every((c) => end <= c.start || c.start + c.duration <= start);

/**
 * Where media dropped at `at` over track `over` lands: on that track when
 * it is of the media's kind and free there, else the nearest free track of
 * that kind, else a new track. Never moves or covers another clip.
 */
export function dropPlan(view: Pick<ProjectView, "media" | "tracks">, media: string, over: string | null, at: Flicks): DropPlan | null {
  const m = view.media.find((x) => x.id === media);
  if (!m) return null;
  const kind: TrackKind = m.hasVideo ? "video" : "audio";
  const start = Math.max(0, at);
  const duration = m.duration;
  const end = start + duration;
  const same = view.tracks.filter((t) => t.kind === kind);
  const here = same.find((t) => t.id === over);
  if (here && free(here, start, end)) return { track: here.id, kind, start, duration };
  // Nearest by position in the track list from the one under the pointer.
  const from = Math.max(0, view.tracks.findIndex((t) => t.id === over));
  const order = [...same].sort((a, b) => Math.abs(view.tracks.indexOf(a) - from) - Math.abs(view.tracks.indexOf(b) - from));
  const other = order.find((t) => free(t, start, end));
  return { track: other?.id ?? null, kind, start, duration };
}
