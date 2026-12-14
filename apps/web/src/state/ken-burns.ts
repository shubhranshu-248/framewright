import { IDENTITY_TRANSFORM, type ClipView, type ProjectView, type TransformKey } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Slow zoom on photos (the "Ken Burns" look): each photo drifts gently in
 * or out over its whole time on screen, alternating from one photo to the
 * next and drifting a little to one side, so a run of stills feels alive.
 * One undo step for every photo.
 */

/** How far the zoom goes, thousandths (112%). */
export const SLOW_ZOOM = 1120;

/** The two keys of photo number `i`: in on even photos, out on odd ones, drifting left and right in turn. */
export function slowZoomKeys(clip: Pick<ClipView, "sourceIn" | "duration" | "speed">, i: number, zoom = SLOW_ZOOM): TransformKey[] {
  const span = Math.round((clip.duration * (clip.speed ?? 1000)) / 1000);
  // Drift a third of the spare room a zoom leaves, so no edge ever shows.
  const drift = Math.round(((zoom - 1000) / 2) * 0.33) * (i % 4 < 2 ? 1 : -1);
  const wide = { ...IDENTITY_TRANSFORM };
  const close = { ...IDENTITY_TRANSFORM, scale: zoom, x: drift };
  const [from, to] = i % 2 === 0 ? [wide, close] : [close, wide];
  return [
    { at: clip.sourceIn, transform: from, ease: "in-out" },
    { at: clip.sourceIn + span, transform: to },
  ];
}

/** The photos to move: the selected ones, or every photo on the timeline when none is selected; in time order. */
export function photosFor(view: ProjectView, selected: readonly string[]): ClipView[] {
  const stills = new Set(view.media.filter((m) => m.still).map((m) => m.id));
  const all = view.tracks
    .filter((t) => t.kind === "video")
    .flatMap((t) => t.clips)
    .filter((c) => stills.has(c.media) && !c.title && !c.adjustment);
  const pick = new Set(selected);
  const chosen = all.some((c) => pick.has(c.id)) ? all.filter((c) => pick.has(c.id)) : all;
  return chosen.sort((a, b) => a.start - b.start);
}

export function slowZoomPhotos(): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const photos = photosFor(session.view(), useSelection.getState().clips);
  if (!photos.length) {
    useProject.setState({ notice: "No photos on the timeline to zoom" });
    return 0;
  }
  try {
    session.setManyTransformKeys(
      photos.map((c, i) => [c.id, slowZoomKeys(c, i)] as const),
      "Slow zoom",
    );
    useProject.setState({ notice: `Slow zoom on ${photos.length} photo${photos.length === 1 ? "" : "s"}` });
    return photos.length;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return 0;
  }
}
