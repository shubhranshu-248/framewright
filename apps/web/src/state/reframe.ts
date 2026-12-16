import { flicksToSeconds, secondsToFlicks, IDENTITY_TRANSFORM, type ClipView, type MediaView, type Transform, type TransformKey } from "@framewright/engine-wasm";
import { create } from "zustand";
import type { FaceTrack } from "../ai/faces-protocol";
import { facesName } from "../ai/matte-pack";
import { faceTrack } from "../player/faces";
import { useProject } from "./project";
import { originalFile, playbackSource } from "./media-files";

/**
 * Smart reframe (8.7): a wide shot in a vertical project (or a tall one in a
 * wide project) is enlarged to fill the frame, and the window slides to
 * follow where the action is. The action is found from movement and detail
 * in small analysis frames; the path is smoothed and only moves when the
 * subject drifts from the middle, then written as transform keyframes.
 * When the faces in the media have been found (face blur, or "Follow
 * faces"), the window follows the faces instead.
 */

/** Analysis frame width (or height for tall pictures), pixels. */
const SIZE = 96;
/** Analysis frames per second of media. */
const RATE = 4;

export interface Fit {
  /** Which way the window slides. */
  axis: "x" | "y";
  /** Size (thousandths) that fills the frame with no bars. */
  scale: number;
  /** Fraction of the frame the contained picture covers along the axis (before scaling). */
  cover: number;
  /** Furthest the window can slide each way, thousandths of the frame. */
  reach: number;
}

/** How a picture of `media` aspect fills a frame of `frame` aspect (width / height), or null if it already does. */
export function fillFit(media: number, frame: number): Fit | null {
  if (Math.abs(media / frame - 1) < 0.02) return null;
  if (media > frame) {
    // Wider picture: contained at full width, bars above and below.
    const cover = 1;
    const s = media / frame;
    return { axis: "x", scale: Math.round(s * 1000), cover, reach: Math.floor((s * cover) / 2 * 1000 - 500) };
  }
  const s = frame / media;
  return { axis: "y", scale: Math.round(s * 1000), cover: 1, reach: Math.floor((s / 2) * 1000 - 500) };
}

/** Where the action is along a row of column weights, 0..1, leaning to the middle when nothing stands out. */
export function focusOf(weights: Float32Array): number {
  let sum = 0;
  let at = 0;
  const n = weights.length;
  for (let i = 0; i < n; i++) {
    const w = weights[i]! ** 2;
    sum += w;
    at += w * ((i + 0.5) / n);
  }
  // A little centre weight, so a still or empty frame settles in the middle.
  const prior = sum * 0.05 + 1e-9;
  return (at + prior * 0.5) / (sum + prior);
}

/**
 * A steady camera path from raw focus points (0..1 across the picture). The
 * whole clip is known, so the path is smoothed both ways (no lag), then the
 * camera holds still while the subject stays within `deadZone` of where it
 * looks and only follows it beyond that.
 */
export function cameraPath(raw: readonly number[], deadZone = 0.05, radius = 3): number[] {
  if (!raw.length) return [];
  // Median of five removes single-frame jumps.
  const med = raw.map((_, i) => {
    const w = raw.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b);
    return w[w.length >> 1]!;
  });
  // Centred average: follows steady movement without falling behind.
  const smooth = med.map((_, i) => {
    const w = med.slice(Math.max(0, i - radius), i + radius + 1);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
  const out: number[] = [];
  let cam = smooth[0]!;
  for (const f of smooth) {
    const off = f - cam;
    if (Math.abs(off) > deadZone) cam = f - Math.sign(off) * deadZone;
    out.push(cam);
  }
  return out;
}

/** Drop points a straight line between their neighbours already gives (within `tol`). */
export function simplify(points: readonly { t: number; v: number }[], tol = 4): { t: number; v: number }[] {
  if (points.length <= 2) return [...points];
  const keep = [points[0]!];
  let last = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[last]!;
    const c = points[i + 1]!;
    // Would skipping every point up to i+1 stay within tolerance?
    let ok = true;
    for (let j = last + 1; j <= i; j++) {
      const p = points[j]!;
      const f = (p.t - a.t) / (c.t - a.t);
      if (Math.abs(a.v + (c.v - a.v) * f - p.v) > tol) {
        ok = false;
        break;
      }
    }
    if (!ok) {
      keep.push(points[i]!);
      last = i;
    }
  }
  keep.push(points[points.length - 1]!);
  return keep;
}

/** Window offset (thousandths) that centres focus `f` (0..1 across the picture). */
export function offsetFor(f: number, fit: Fit): number {
  const s = fit.scale / 1000;
  const along = (f - 0.5) * fit.cover * s * 1000;
  // x moves right; y moves up, and picture rows run down.
  const v = fit.axis === "x" ? -along : along;
  return Math.round(Math.max(-fit.reach, Math.min(fit.reach, v))) + 0;
}

/** Least share of the analysis points that must show a face for faces to lead the camera. */
const FACE_SHARE = 0.3;

/**
 * Focus points from faces found in [from, to] (media seconds), at the
 * analysis rate: the middle of the faces along the axis, bigger (closer)
 * faces counting more. Points without a face are left out, so the camera
 * holds. Null when faces show too rarely to lead.
 */
export function faceFocus(track: Pick<FaceTrack, "fps" | "from" | "frames">, from: number, to: number, axis: "x" | "y"): { t: number; f: number }[] | null {
  const out: { t: number; f: number }[] = [];
  let tried = 0;
  for (let t = from; t < to || tried === 0; t += 1 / RATE) {
    tried++;
    const i = Math.round((t - track.from) * track.fps);
    const box = track.frames[i];
    if (!box?.length) continue;
    let sum = 0;
    let at = 0;
    for (let k = 0; k + 3 < box.length; k += 4) {
      const [x, y, w, h] = [box[k]!, box[k + 1]!, box[k + 2]!, box[k + 3]!];
      const area = w * h;
      sum += area;
      at += area * (axis === "x" ? x + w / 2 : y + h / 2);
    }
    if (sum > 0) out.push({ t, f: Math.min(1, Math.max(0, at / sum)) });
  }
  return out.length >= tried * FACE_SHARE && out.length ? out : null;
}

export const useReframe = create<{ busy: boolean; progress: number }>(() => ({ busy: false, progress: 0 }));

/** Focus points of a media stretch, real seconds. */
async function focusPoints(media: MediaView, from: number, to: number, axis: "x" | "y", onProgress: (f: number) => void): Promise<{ t: number; f: number }[]> {
  const src = await playbackSource(media.fingerprint);
  if (!src) throw new Error("the file is offline");
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("the picture cannot be decoded");
    const aspect = track.displayWidth / track.displayHeight;
    const w = axis === "x" ? SIZE : Math.max(8, Math.round(SIZE * aspect));
    const h = axis === "x" ? Math.max(8, Math.round(SIZE / aspect)) : SIZE;
    const sink = new CanvasSink(track, { width: w, height: h, fit: "fill", poolSize: 2 });
    const scratch = new OffscreenCanvas(w, h);
    const ctx = scratch.getContext("2d", { willReadFrequently: true })!;
    const times: number[] = [];
    for (let t = from; t < to; t += 1 / RATE) times.push(t);
    if (!times.length) times.push(from);
    const out: { t: number; f: number }[] = [];
    let prev: Float32Array | null = null;
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      const t = times[i++]!;
      onProgress(i / times.length);
      if (!frame) continue;
      ctx.drawImage(frame.canvas, 0, 0);
      const px = ctx.getImageData(0, 0, w, h).data;
      const luma = new Float32Array(w * h);
      for (let k = 0; k < luma.length; k++) luma[k] = 0.2126 * px[k * 4]! + 0.7152 * px[k * 4 + 1]! + 0.0722 * px[k * 4 + 2]!;
      const n = axis === "x" ? w : h;
      const weights = new Float32Array(n);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const k = y * w + x;
          // Detail (gradient) plus movement since the last analysis frame.
          const edge = Math.abs(luma[k + 1]! - luma[k - 1]!) + Math.abs(luma[k + w]! - luma[k - w]!);
          const motion = prev ? Math.abs(luma[k]! - prev[k]!) : 0;
          { const j = axis === "x" ? x : y; weights[j] = weights[j]! + edge * 0.25 + motion * 2; }
        }
      }
      prev = luma;
      out.push({ t, f: focusOf(weights) });
    }
    return out;
  } finally {
    input.dispose();
  }
}

/** Width / height of a piece of media's picture (16/9 when it cannot be read). */
export async function mediaAspect(media: MediaView): Promise<number> {
  // A photo plays as a short video made from it: read the picture itself.
  const photo = media.still ? originalFile(media.fingerprint) : null;
  if (photo) {
    const bmp = await createImageBitmap(photo);
    const a = bmp.width / bmp.height;
    bmp.close();
    return a;
  }
  const src = await playbackSource(media.fingerprint);
  if (!src) throw new Error(`${media.name} is offline`);
  const { ALL_FORMATS, BlobSource, Input } = await import("mediabunny");
  const probe = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  try {
    const track = await probe.getPrimaryVideoTrack();
    return track ? track.displayWidth / track.displayHeight : 16 / 9;
  } finally {
    probe.dispose();
  }
}

/**
 * Transform keyframes that fill a frame of `frameAspect` with the clip and
 * follow the action, or null when the picture already fills it.
 */
export async function reframeKeys(clip: ClipView, media: MediaView, frameAspect: number, onProgress: (f: number) => void, aspect?: number): Promise<TransformKey[] | null> {
  return (await reframe(clip, media, frameAspect, onProgress, aspect))?.keys ?? null;
}

/** Keyframes as reframeKeys, and whether faces or the action led the camera. */
export async function reframe(
  clip: ClipView,
  media: MediaView,
  frameAspect: number,
  onProgress: (f: number) => void,
  aspect?: number,
): Promise<{ keys: TransformKey[]; by: "faces" | "action" } | null> {
  const fit = fillFit(aspect ?? (await mediaAspect(media)), frameAspect);
  if (!fit) return null;
  const speed = (clip.speed ?? 1000) / 1000;
  const total = flicksToSeconds(media.duration);
  const vFrom = flicksToSeconds(clip.sourceIn);
  const vTo = vFrom + flicksToSeconds(clip.duration) * speed;
  const [from, to] = clip.reversed ? [total - vTo, total - vFrom] : [vFrom, vTo];
  const faces = await faceTrack(facesName(media.fingerprint));
  const byFaces = faces ? faceFocus(faces, from, to, fit.axis) : null;
  const points = byFaces ?? (await focusPoints(media, from, to, fit.axis, onProgress));
  if (!points.length) throw new Error("no frames could be read");
  // Hold still while the subject stays within an eighth of the visible window of the middle.
  const path = cameraPath(points.map((p) => p.f), (0.125 * 1000) / fit.scale);
  const raw = points.map((p, i) => ({ t: clip.reversed ? total - p.t : p.t, v: offsetFor(path[i]!, fit) })).sort((a, b) => a.t - b.t);
  const pts = simplify(raw);
  const base: Transform = { ...IDENTITY_TRANSFORM, ...clip.transform, x: 0, y: 0, scale: fit.scale };
  return { keys: pts.map((p) => ({ at: secondsToFlicks(p.t), transform: { ...base, [fit.axis]: p.v } })), by: byFaces ? "faces" : "action" };
}

/**
 * Fill the frame with the clip and follow the action, as transform keyframes
 * (one undo step). With `follow` "faces", the faces are found first (once
 * per media file, on this device) and the window keeps them in frame.
 */
export async function reframeClip(clip: ClipView, follow: "action" | "faces" = "action"): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useReframe.getState().busy) return 0;
  const view = session.view();
  const media = view.media.find((m) => m.id === clip.media);
  if (!media || media.still || clip.title || clip.freeze) {
    useProject.setState({ notice: "Smart reframe works on video clips" });
    return 0;
  }
  useReframe.setState({ busy: true, progress: 0 });
  let found = true;
  try {
    if (follow === "faces") {
      useProject.setState({ notice: "Finding faces…" });
      const { findFaces, useFaces } = await import("./faces");
      const stop = useFaces.subscribe((s) => {
        const job = s.jobs[clip.id];
        if (job?.stage === "working") useReframe.setState({ progress: (job.done / Math.max(1, job.total)) * 0.9 });
      });
      try {
        found = await findFaces(clip.id);
      } finally {
        stop();
      }
    }
    useProject.setState({ notice: "Working out the framing…" });
    const got = await reframe(clip, media, view.width / view.height, (p) => useReframe.setState({ progress: p }));
    if (!got) {
      useProject.setState({ notice: "This clip already fills the frame" });
      return 0;
    }
    const { keys, by } = got;
    session.setTransformKeys(clip.id, keys, "Smart reframe");
    const n = `${keys.length} keyframe${keys.length === 1 ? "" : "s"}`;
    const note = by === "faces" ? `Reframed on the faces with ${n}` : follow === "faces" ? `${found ? "Too few faces to follow" : "Could not find faces"}; reframed on the action with ${n}` : `Reframed with ${n}`;
    useProject.setState({ notice: note });
    return keys.length;
  } catch (err) {
    useProject.setState({ notice: `Could not reframe: ${err instanceof Error ? err.message : String(err)}` });
    return 0;
  } finally {
    useReframe.setState({ busy: false, progress: 0 });
  }
}
