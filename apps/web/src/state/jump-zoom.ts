import { FLICKS_PER_SECOND, flicksToSeconds, IDENTITY_TRANSFORM, type ClipView, type ProjectView, type Transform } from "@framewright/engine-wasm";
import type { FaceTrack } from "../ai/faces-protocol";
import { useProject } from "./project";
import { useSelection } from "./selection";

type FaceTrackLike = Pick<FaceTrack, "fps" | "from" | "frames">;

/**
 * Zoom on jump cuts: after pauses are cut out of a talking clip, every other
 * piece is pushed in a little, so each cut reads as a change of shot instead
 * of a jump. The zoom keeps the speaker's face where it was when faces have
 * been found for the file, else it zooms on the middle. One undo step.
 */

/** Push-in size, thousandths (115%). */
export const JUMP_ZOOM = 1150;

/** Clips that follow straight on from a clip of the same file, from later in it: runs of two or more. */
export function jumpRuns(clips: readonly ClipView[], tolerance: number): ClipView[][] {
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  const runs: ClipView[][] = [];
  let run: ClipView[] = [];
  for (const c of sorted) {
    const prev = run[run.length - 1];
    const joins = prev && prev.media === c.media && Math.abs(c.start - (prev.start + prev.duration)) <= tolerance && c.sourceIn > prev.sourceIn && !c.dissolve;
    if (joins) run.push(c);
    else {
      if (run.length > 1) runs.push(run);
      run = [c];
    }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

/** A push-in of `scale` that keeps the point (fx, fy) (picture fractions, y down) where it was. */
export function zoomAround(scale: number, fx = 0.5, fy = 0.5): Transform {
  const grow = scale / 1000 - 1;
  const reach = grow * 500;
  const clamp = (v: number) => Math.round(Math.max(-reach, Math.min(reach, v))) + 0;
  // x moves right; y moves up, and picture rows run down.
  return { ...IDENTITY_TRANSFORM, scale, x: clamp(-(fx - 0.5) * grow * 1000), y: clamp((fy - 0.5) * grow * 1000) };
}

function untouched(c: ClipView): boolean {
  const t = c.transform ?? IDENTITY_TRANSFORM;
  return !c.transformKeys?.length && (Object.keys(IDENTITY_TRANSFORM) as (keyof Transform)[]).every((k) => t[k] === IDENTITY_TRANSFORM[k]);
}

/** The middle of the biggest face over [from, to] media seconds, or null when faces show in under a third of it. */
export function faceCentre(track: FaceTrackLike, from: number, to: number): [number, number] | null {
  const a = Math.max(0, Math.round((from - track.from) * track.fps));
  const b = Math.min(track.frames.length - 1, Math.round((to - track.from) * track.fps));
  if (b < a) return null;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let i = a; i <= b; i++) {
    const f = track.frames[i]!;
    let best = -1;
    for (let j = 0; j + 3 < f.length; j += 4) if (best < 0 || f[j + 2]! * f[j + 3]! > f[best + 2]! * f[best + 3]!) best = j;
    if (best < 0) continue;
    sx += f[best]! + f[best + 2]! / 2;
    sy += f[best + 1]! + f[best + 3]! / 2;
    n++;
  }
  return n >= (b - a + 1) / 3 ? [sx / n, sy / n] : null;
}

/** Every other clip of each jump-cut run, pushed in; clips already moved or sized by hand are left alone. */
export function jumpZoomPlan(clips: readonly ClipView[], tolerance: number, focus: (c: ClipView) => [number, number] | null = () => null, scale = JUMP_ZOOM): [string, Transform][] {
  const out: [string, Transform][] = [];
  for (const run of jumpRuns(clips, tolerance)) {
    run.forEach((c, i) => {
      if (i % 2 === 1 && untouched(c)) {
        const f = focus(c);
        out.push([c.id, f ? zoomAround(scale, f[0], f[1]) : zoomAround(scale)]);
      }
    });
  }
  return out;
}

/** Zoom the jump cuts on the selected clip's track. Returns how many clips were pushed in. */
export async function zoomJumpCuts(view: ProjectView = useProject.getState().session!.view()): Promise<number> {
  const session = useProject.getState().session;
  if (!session) return 0;
  const sel = useSelection.getState().clip;
  const track = view.tracks.find((t) => t.kind === "video" && t.clips.some((c) => c.id === sel)) ?? view.tracks.find((t) => t.kind === "video");
  if (!track) return 0;
  const { faceTrack } = await import("../player/faces");
  const { facesName } = await import("../ai/matte-pack");
  const faces = new Map<string, FaceTrackLike | null>();
  for (const c of track.clips) {
    if (faces.has(c.media)) continue;
    const m = view.media.find((x) => x.id === c.media);
    faces.set(c.media, m ? await faceTrack(facesName(m.fingerprint)) : null);
  }
  // Half a frame either way still counts as following straight on.
  const tolerance = Math.ceil((FLICKS_PER_SECOND * view.fpsDen) / view.fpsNum / 2);
  const plan = jumpZoomPlan(track.clips, tolerance, (c) => {
    const t = faces.get(c.media);
    if (!t) return null;
    const from = flicksToSeconds(c.sourceIn);
    return faceCentre(t, from, from + flicksToSeconds(c.duration) * ((c.speed ?? 1000) / 1000));
  });
  if (plan.length === 0) {
    useProject.setState({ notice: "No jump cuts to zoom: cut pauses out of a clip first, or reset clips moved by hand" });
    return 0;
  }
  session.setClipTransforms(plan, "Zoom jump cuts");
  useProject.setState({ notice: `Pushed in ${plan.length} jump cut${plan.length === 1 ? "" : "s"}` });
  return plan.length;
}
