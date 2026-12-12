import { flicksToSeconds, secondsToFlicks, type ClipView, type MaskKey } from "@framewright/engine-wasm";
import { create } from "zustand";
import { useProject } from "./project";
import { playbackSource } from "./media-files";
import { maskPathAt } from "../player/mask-path";

/**
 * Mask tracking (8.3): the picture inside the mask at the playhead is
 * followed through the rest of the clip, forwards and backwards, by
 * matching it in small grey analysis frames; the path is written as mask
 * keys at media times, so trims, splits and speed changes keep it in place.
 */

/** Analysis frame width, pixels. */
const WIDTH = 160;
/** Analysis frames per second of media. */
const RATE = 10;
/** Template size limits, analysis pixels. */
const MIN_PATCH = 8;
const MAX_PATCH = 40;
/** How far the subject may move between analysis frames, analysis pixels. */
const REACH = 10;

export interface Frame {
  w: number;
  h: number;
  luma: Float32Array;
}

/** Mean-removed patch of `f` with top-left (x, y), size pw × ph. */
export function patchOf(f: Frame, x: number, y: number, pw: number, ph: number): Float32Array {
  const out = new Float32Array(pw * ph);
  let sum = 0;
  for (let j = 0; j < ph; j++) {
    for (let i = 0; i < pw; i++) {
      const v = f.luma[(y + j) * f.w + (x + i)]!;
      out[j * pw + i] = v;
      sum += v;
    }
  }
  const mean = sum / out.length;
  for (let k = 0; k < out.length; k++) out[k] = out[k]! - mean;
  return out;
}

/**
 * Where template `tpl` (pw × ph, mean removed) best fits in `f` near
 * top-left (x0, y0): the top-left with the smallest sum of absolute
 * differences within `reach` pixels.
 */
export function bestMatch(f: Frame, tpl: Float32Array, pw: number, ph: number, x0: number, y0: number, reach = REACH): { x: number; y: number } {
  let best = Infinity;
  let bx = x0;
  let by = y0;
  for (let dy = -reach; dy <= reach; dy++) {
    const y = y0 + dy;
    if (y < 0 || y + ph > f.h) continue;
    for (let dx = -reach; dx <= reach; dx++) {
      const x = x0 + dx;
      if (x < 0 || x + pw > f.w) continue;
      const p = patchOf(f, x, y, pw, ph);
      let sad = 0;
      for (let k = 0; k < p.length && sad < best; k++) sad += Math.abs(p[k]! - tpl[k]!);
      // Ties go to the smaller move, so a flat area holds still.
      const score = sad + (Math.abs(dx) + Math.abs(dy)) * 1e-3;
      if (score < best) {
        best = score;
        bx = x;
        by = y;
      }
    }
  }
  return { x: bx, y: by };
}

/**
 * Centres (0..1) of the picture under the mask in each frame, starting from
 * frame `from` at centre (cx, cy) with mask size (mw, mh) as picture
 * fractions. The template adapts slowly so gradual changes are followed.
 */
export function trackFrames(frames: readonly Frame[], from: number, cx: number, cy: number, mw: number, mh: number): { x: number; y: number }[] {
  const f0 = frames[from]!;
  const pw = Math.max(MIN_PATCH, Math.min(MAX_PATCH, Math.round(mw * f0.w)));
  const ph = Math.max(MIN_PATCH, Math.min(MAX_PATCH, Math.round(mh * f0.h)));
  const clampX = (x: number) => Math.max(0, Math.min(f0.w - pw, x));
  const clampY = (y: number) => Math.max(0, Math.min(f0.h - ph, y));
  const startX = clampX(Math.round(cx * f0.w - pw / 2));
  const startY = clampY(Math.round(cy * f0.h - ph / 2));
  // Keep the mask's own offset from the patch centre (it may sit near an edge).
  const offX = cx - (startX + pw / 2) / f0.w;
  const offY = cy - (startY + ph / 2) / f0.h;
  const out: { x: number; y: number }[] = new Array(frames.length);
  out[from] = { x: cx, y: cy };
  for (const dir of [1, -1]) {
    let tpl = patchOf(f0, startX, startY, pw, ph);
    let x = startX;
    let y = startY;
    for (let i = from + dir; i >= 0 && i < frames.length; i += dir) {
      const f = frames[i]!;
      ({ x, y } = bestMatch(f, tpl, pw, ph, x, y));
      const now = patchOf(f, x, y, pw, ph);
      tpl = tpl.map((v, k) => v * 0.9 + now[k]! * 0.1);
      out[i] = { x: (x + pw / 2) / f.w + offX, y: (y + ph / 2) / f.h + offY };
    }
  }
  return out;
}

/**
 * Fewer keys for the same path: drops points that a straight line from the
 * kept neighbours already passes within `tol` thousandths of.
 */
export function simplifyPath(pts: readonly { t: number; x: number; y: number }[], tol = 3): { t: number; x: number; y: number }[] {
  if (pts.length <= 2) return [...pts];
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const pa = pts[a]!;
    const pb = pts[b]!;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const p = pts[i]!;
      const f = (p.t - pa.t) / (pb.t - pa.t || 1);
      const d = Math.max(Math.abs(p.x - (pa.x + (pb.x - pa.x) * f)), Math.abs(p.y - (pa.y + (pb.y - pa.y) * f)));
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

export const useMaskTrack = create<{ busy: boolean; progress: number }>(() => ({ busy: false, progress: 0 }));

/** Grey analysis frames of a media stretch at real times `times` (seconds). */
async function readFrames(fingerprint: string, times: readonly number[], onProgress: (f: number) => void): Promise<(Frame | null)[]> {
  const src = await playbackSource(fingerprint);
  if (!src) throw new Error("the file is offline");
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("the picture cannot be decoded");
    const w = WIDTH;
    const h = Math.max(8, Math.round(WIDTH / (track.displayWidth / track.displayHeight)));
    const sink = new CanvasSink(track, { width: w, height: h, fit: "fill", poolSize: 2 });
    const scratch = new OffscreenCanvas(w, h);
    const ctx = scratch.getContext("2d", { willReadFrequently: true })!;
    const out: (Frame | null)[] = [];
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      onProgress((out.length + 1) / times.length);
      if (!frame) {
        out.push(null);
        continue;
      }
      ctx.drawImage(frame.canvas, 0, 0);
      const px = ctx.getImageData(0, 0, w, h).data;
      const luma = new Float32Array(w * h);
      for (let k = 0; k < luma.length; k++) luma[k] = 0.2126 * px[k * 4]! + 0.7152 * px[k * 4 + 1]! + 0.0722 * px[k * 4 + 2]!;
      out.push({ w, h, luma });
    }
    return out;
  } finally {
    input.dispose();
  }
}

/**
 * Track `clip`'s mask from timeline time `playhead` (seconds) through the
 * whole clip, as one undo step. Returns the number of keys written.
 */
export async function trackMask(clip: ClipView, playhead: number): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useMaskTrack.getState().busy) return 0;
  const view = session.view();
  const media = view.media.find((m) => m.id === clip.media);
  const mask = clip.mask;
  if (!mask) {
    useProject.setState({ notice: "Add a mask first, then put it over what it should follow" });
    return 0;
  }
  if (!media || media.still || clip.freeze || clip.title || clip.adjustment) {
    useProject.setState({ notice: "Mask tracking follows moving video" });
    return 0;
  }
  useMaskTrack.setState({ busy: true, progress: 0 });
  useProject.setState({ notice: "Tracking the mask…" });
  try {
    const speed = (clip.speed ?? 1000) / 1000;
    const total = flicksToSeconds(media.duration);
    // Media times in the clip's own convention (counted from the end when reversed).
    const from = flicksToSeconds(clip.sourceIn);
    const to = Math.min(from + flicksToSeconds(clip.duration) * speed, total);
    const times: number[] = [];
    for (let t = from; t < to - 1e-6; t += 1 / RATE) times.push(t);
    times.push(Math.max(from, to - 1e-3));
    const real = times.map((t) => (clip.reversed ? Math.max(0, total - t - 1e-3) : t));
    const order = real.map((_, i) => i).sort((a, b) => real[a]! - real[b]!);
    const decoded = await readFrames(media.fingerprint, order.map((i) => real[i]!), (p) => useMaskTrack.setState({ progress: p }));
    const frames: (Frame | null)[] = new Array(times.length);
    order.forEach((i, k) => (frames[i] = decoded[k] ?? null));
    // Carry over a frame that could not be read so the path stays continuous.
    for (let i = 0; i < frames.length; i++) frames[i] ??= frames[i - 1] ?? frames.find((f) => f) ?? null;
    if (!frames[0]) throw new Error("no frames could be read");
    const at = from + Math.max(0, playhead - flicksToSeconds(clip.start)) * speed;
    const start = Math.max(0, Math.min(times.length - 1, Math.round((at - from) * RATE)));
    // Start where the mask is seen at the playhead (on its old path, if tracked).
    const seen = maskPathAt(clip.maskPath ?? [], at) ?? mask;
    const path = trackFrames(frames as Frame[], start, seen.x / 1000, seen.y / 1000, mask.width / 1000, mask.height / 1000);
    const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v * 1000)));
    let pts = simplifyPath(path.map((p, i) => ({ t: times[i]!, x: clamp(p.x), y: clamp(p.y) })));
    for (let tol = 6; pts.length > 512; tol *= 2) pts = simplifyPath(pts, tol);
    const keys: MaskKey[] = pts.map((p) => ({ at: secondsToFlicks(p.t), x: p.x, y: p.y }));
    session.setMaskPath(clip.id, keys);
    useProject.setState({ notice: `Mask tracked with ${keys.length} point${keys.length === 1 ? "" : "s"}` });
    return keys.length;
  } catch (err) {
    useProject.setState({ notice: `Could not track the mask: ${err instanceof Error ? err.message : String(err)}` });
    return 0;
  } finally {
    useMaskTrack.setState({ busy: false, progress: 0 });
  }
}
