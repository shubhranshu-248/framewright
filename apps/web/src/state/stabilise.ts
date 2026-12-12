import { flicksToSeconds, secondsToFlicks, IDENTITY_TRANSFORM, type ClipView, type Transform, type TransformKey } from "@framewright/engine-wasm";
import { create } from "zustand";
import { useProject } from "./project";
import { playbackSource } from "./media-files";
import { simplifyPath, type Frame } from "./mask-track";

/**
 * Stabilisation (8.8): the camera's shake is measured as the whole
 * picture's movement from frame to frame in small grey analysis frames,
 * the path is smoothed (or held still for a tripod look), and the
 * difference is undone with position keyframes, enlarged just enough that
 * no edge shows.
 */

/** Analysis frame width, pixels. */
const WIDTH = 160;
/** Analysis frames per second of media. */
const RATE = 10;
/** Most the picture may be enlarged to hide the edges. */
export const MAX_ZOOM = 1.2;

export type StabiliseMode = "smooth" | "tripod";

/** Half-size frame (2 × 2 average) for the coarse search. */
export function half(f: Frame): Frame {
  const w = f.w >> 1;
  const h = f.h >> 1;
  const luma = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = 2 * y * f.w + 2 * x;
      luma[y * w + x] = (f.luma[k]! + f.luma[k + 1]! + f.luma[k + f.w]! + f.luma[k + f.w + 1]!) / 4;
    }
  }
  return { w, h, luma };
}

/** Mean absolute difference of `b` shifted by (dx, dy) against `a`, over the middle of the frame. */
function cost(a: Frame, b: Frame, dx: number, dy: number, border: number): number {
  let sum = 0;
  let n = 0;
  for (let y = border; y < a.h - border; y++) {
    const ra = y * a.w;
    const rb = (y + dy) * b.w + dx;
    for (let x = border; x < a.w - border; x++) {
      sum += Math.abs(a.luma[ra + x]! - b.luma[rb + x]!);
      n++;
    }
  }
  return sum / Math.max(1, n);
}

/** Vertex of the parabola through three costs at -1, 0, 1 (sub-pixel offset, -0.5..0.5). */
function vertex(l: number, c: number, r: number): number {
  const d = l - 2 * c + r;
  return d > 1e-9 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0;
}

/**
 * How far the picture moved from `a` to `b`, in pixels of `a` (content at
 * (x, y) in `a` is at (x + dx, y + dy) in `b`). Coarse search on half-size
 * frames, then a refine and a sub-pixel fit at full size.
 */
export function shiftBetween(a: Frame, b: Frame, reach = 12): { dx: number; dy: number } {
  const ha = half(a);
  const hb = half(b);
  const r = Math.ceil(reach / 2);
  let best = Infinity;
  let cx = 0;
  let cy = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const c = cost(ha, hb, dx, dy, r + 1) + (Math.abs(dx) + Math.abs(dy)) * 1e-4;
      if (c < best) {
        best = c;
        cx = dx;
        cy = dy;
      }
    }
  }
  const border = reach + 3;
  let fx = cx * 2;
  let fy = cy * 2;
  best = Infinity;
  const at = new Map<string, number>();
  const c = (dx: number, dy: number) => {
    const k = `${dx},${dy}`;
    let v = at.get(k);
    if (v === undefined) at.set(k, (v = cost(a, b, dx, dy, border)));
    return v;
  };
  let bx = fx;
  let by = fy;
  for (let dy = fy - 2; dy <= fy + 2; dy++) {
    for (let dx = fx - 2; dx <= fx + 2; dx++) {
      const v = c(dx, dy);
      if (v < best) {
        best = v;
        bx = dx;
        by = dy;
      }
    }
  }
  fx = bx + vertex(c(bx - 1, by), best, c(bx + 1, by));
  fy = by + vertex(c(bx, by - 1), best, c(bx, by + 1));
  return { dx: fx, dy: fy };
}

/** A Gaussian-smoothed copy of `v` (sigma in samples), with ends that hold. */
export function smoothed(v: readonly number[], sigma: number): number[] {
  const r = Math.ceil(sigma * 3);
  const w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  return v.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let j = -r; j <= r; j++) {
      const k = Math.max(0, Math.min(v.length - 1, i + j));
      s += v[k]! * w[j + r]!;
      n += w[j + r]!;
    }
    return s / n;
  });
}

/**
 * Corrections (picture fractions, x right and y down) that take the camera
 * from its measured path to a steady one, and the zoom that hides the edges
 * they open. `path` is the camera's position in picture fractions per frame.
 */
export function corrections(path: readonly { x: number; y: number }[], mode: StabiliseMode, sigma = RATE * 0.8): { dx: number[]; dy: number[]; zoom: number } {
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  const steady = (v: number[]) => (mode === "tripod" ? v.map(() => v.reduce((a, b) => a + b, 0) / v.length) : smoothed(v, sigma));
  const sx = steady(xs);
  const sy = steady(ys);
  let dx = xs.map((x, i) => sx[i]! - x);
  let dy = ys.map((y, i) => sy[i]! - y);
  const most = Math.max(...dx.map(Math.abs), ...dy.map(Math.abs), 0);
  // Moving the picture by m (as a share of it) needs an enlargement of 1 / (1 - 2m).
  const limit = (1 - 1 / MAX_ZOOM) / 2;
  if (most > limit) {
    const k = limit / most;
    dx = dx.map((v) => v * k);
    dy = dy.map((v) => v * k);
  }
  const zoom = 1 / (1 - 2 * Math.min(most, limit));
  return { dx, dy, zoom };
}

export const useStabilise = create<{ busy: boolean; progress: number }>(() => ({ busy: false, progress: 0 }));

async function readFrames(fingerprint: string, times: readonly number[], onProgress: (f: number) => void): Promise<(Frame | null)[]> {
  const src = await playbackSource(fingerprint);
  if (!src) throw new Error("the file is offline");
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("the picture cannot be decoded");
    const w = WIDTH;
    const h = Math.max(16, Math.round(WIDTH / (track.displayWidth / track.displayHeight)));
    const sink = new CanvasSink(track, { width: w, height: h, fit: "fill", poolSize: 2 });
    const ctx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
    const out: (Frame | null)[] = [];
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      onProgress(((out.length + 1) / times.length) * 0.7);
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

/** Steady `clip` with position keyframes (one undo step). Returns the number of keys. */
export async function stabiliseClip(clip: ClipView, mode: StabiliseMode): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useStabilise.getState().busy) return 0;
  const view = session.view();
  const media = view.media.find((m) => m.id === clip.media);
  if (!media || media.still || clip.title || clip.adjustment || clip.freeze) {
    useProject.setState({ notice: "Stabilising works on video clips" });
    return 0;
  }
  useStabilise.setState({ busy: true, progress: 0 });
  useProject.setState({ notice: "Measuring the camera shake…" });
  try {
    const speed = (clip.speed ?? 1000) / 1000;
    const total = flicksToSeconds(media.duration);
    const vFrom = flicksToSeconds(clip.sourceIn);
    const vTo = Math.min(total, vFrom + flicksToSeconds(clip.duration) * speed);
    // Real media times, in playing order of the file.
    const [from, to] = clip.reversed ? [total - vTo, total - vFrom] : [vFrom, vTo];
    const times: number[] = [];
    for (let t = from; t < to - 1e-6; t += 1 / RATE) times.push(t);
    if (times.length < 2) throw new Error("the clip is too short");
    const frames = await readFrames(media.fingerprint, times, (p) => useStabilise.setState({ progress: p }));
    for (let i = 0; i < frames.length; i++) frames[i] ??= frames[i - 1] ?? frames.find((f) => f) ?? null;
    if (!frames[0]) throw new Error("no frames could be read");
    // The camera's path: the opposite of the picture's movement, summed.
    const path = [{ x: 0, y: 0 }];
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!;
      const s = shiftBetween(a, frames[i]!);
      const p = path[i - 1]!;
      path.push({ x: p.x - s.dx / a.w, y: p.y - s.dy / a.h });
      if (i % 10 === 0) useStabilise.setState({ progress: 0.7 + (0.3 * i) / frames.length });
    }
    const { dx, dy, zoom } = corrections(path, mode);
    const base: Transform = { ...IDENTITY_TRANSFORM, ...clip.transform };
    const scale = (base.scale / 1000) * zoom;
    // The picture's content moved by -camera; moving the picture by +camera - steady (dx) undoes it.
    const raw = times.map((t, i) => ({
      t: clip.reversed ? total - t : t,
      x: Math.round(base.x - dx[i]! * scale * 1000),
      y: Math.round(base.y + dy[i]! * scale * 1000),
    }));
    raw.sort((a, b) => a.t - b.t);
    let pts = simplifyPath(raw, 1);
    for (let tol = 2; pts.length > 512; tol *= 2) pts = simplifyPath(raw, tol);
    const keys: TransformKey[] = pts.map((p) => ({ at: secondsToFlicks(p.t), transform: { ...base, scale: Math.round(scale * 1000), x: p.x, y: p.y } }));
    session.setTransformKeys(clip.id, keys, "Stabilise");
    useProject.setState({ notice: `Stabilised (enlarged ${Math.round((zoom - 1) * 100)}%) with ${keys.length} keyframe${keys.length === 1 ? "" : "s"}` });
    return keys.length;
  } catch (err) {
    useProject.setState({ notice: `Could not stabilise: ${err instanceof Error ? err.message : String(err)}` });
    return 0;
  } finally {
    useStabilise.setState({ busy: false, progress: 0 });
  }
}
