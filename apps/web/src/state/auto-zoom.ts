import { create } from "zustand";
import { IDENTITY_TRANSFORM, flicksToSeconds, secondsToFlicks, type ClipView, type Transform, type TransformKey } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { playbackSource } from "./media-files";

/**
 * Auto zoom for screen recordings: look for where the screen changes (typing,
 * a menu opening, a button lighting up) and glide in on it, then back out
 * when the action moves or the whole screen changes. Keys go on the clip's
 * own motion, so every zoom can be adjusted on the Motion page; one undo step.
 */

/** Frames looked at per second, and their size. */
export const SCAN_FPS = 4;
const W = 384;
const H = 216;
/** Luma step (0..255) that counts as a change. */
const CHANGE = 20;

/** Where the screen changed between two frames, as fractions of the frame, and how much of it changed. */
export interface Activity {
  t: number;
  /** Changed share of the frame (0..1). */
  share: number;
  /** Centre of the change. */
  cx: number;
  cy: number;
}

/** Compare two greyscale frames `w`×`h`; null when (almost) nothing changed. */
export function activityBetween(a: Uint8Array, b: Uint8Array, w: number, h: number, t: number): Activity | null {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (Math.abs(a[i]! - b[i]!) > CHANGE) {
        n++;
        sx += x;
        sy += y;
      }
    }
  }
  if (n < Math.max(3, w * h * 0.00005)) return null;
  return { t, share: n / (w * h), cx: (sx / n + 0.5) / w, cy: (sy / n + 0.5) / h };
}

export interface ZoomSpan {
  from: number;
  to: number;
  cx: number;
  cy: number;
}

export interface ZoomOptions {
  /** A change larger than this share of the screen (a scroll, a new page) is not something to zoom in on. */
  maxShare?: number;
  /** Changes this close (fraction of the frame) count as the same spot. */
  near?: number;
  /** Seconds the zoom holds after the last change. */
  hold?: number;
  /** Shortest zoom worth doing, seconds. */
  minSpan?: number;
}

/** Spans to zoom into, from activity samples in time order. */
export function planZooms(samples: readonly (Activity | null)[], o: ZoomOptions = {}): ZoomSpan[] {
  const maxShare = o.maxShare ?? 0.2;
  const near = o.near ?? 0.22;
  const hold = o.hold ?? 1.2;
  const minSpan = o.minSpan ?? 1.5;
  const spans: (ZoomSpan & { n: number; last: number })[] = [];
  for (const s of samples) {
    if (!s) continue;
    const cur = spans[spans.length - 1];
    if (s.share > maxShare) {
      // The whole screen moved: end the zoom there.
      if (cur && cur.to > s.t) cur.to = Math.max(cur.from, s.t);
      continue;
    }
    if (cur && s.t - cur.last <= hold && Math.hypot(s.cx - cur.cx, s.cy - cur.cy) <= near) {
      // Follow the spot slowly, as an average.
      cur.cx = (cur.cx * cur.n + s.cx) / (cur.n + 1);
      cur.cy = (cur.cy * cur.n + s.cy) / (cur.n + 1);
      cur.n++;
      cur.last = s.t;
      cur.to = s.t + hold;
      continue;
    }
    if (cur && cur.to > s.t) cur.to = s.t;
    spans.push({ from: s.t, to: s.t + hold, cx: s.cx, cy: s.cy, n: 1, last: s.t });
  }
  return spans.filter((s) => s.to - s.from >= minSpan).map(({ from, to, cx, cy }) => ({ from, to, cx, cy }));
}

/** How far the auto zoom goes, thousandths (160%). */
export const AUTO_ZOOM = 1600;
/** Seconds to glide in and out. */
export const GLIDE = 0.45;

/** The transform that shows point (cx, cy) (fractions, y down) at `scale`, kept inside the picture. */
export function zoomOn(base: Transform, cx: number, cy: number, scale = AUTO_ZOOM): Transform {
  const s = (scale / 1000) * (base.scale / 1000);
  const room = (s - 1) / 2;
  const clamp = (v: number) => Math.max(-room, Math.min(room, v));
  return { ...base, scale: Math.round(s * 1000), x: Math.round(clamp(-(cx - 0.5) * s) * 1000), y: Math.round(clamp((cy - 0.5) * s) * 1000) };
}

/** Keys (media flicks) for a clip: wide, glide in, hold on the spot, glide out, for each span (media seconds). */
export function zoomKeys(clip: Pick<ClipView, "sourceIn" | "duration" | "speed" | "transform">, spans: readonly ZoomSpan[], scale = AUTO_ZOOM): TransformKey[] {
  const base = clip.transform ?? IDENTITY_TRANSFORM;
  const inS = flicksToSeconds(clip.sourceIn);
  const outS = inS + (flicksToSeconds(clip.duration) * (clip.speed ?? 1000)) / 1000;
  const keys: { t: number; transform: Transform; ease?: "in-out" | "hold" }[] = [];
  let lastT = -Infinity;
  for (const sp of spans) {
    const a = Math.max(inS, sp.from - GLIDE, lastT + 0.05);
    const b = Math.min(outS, sp.from);
    const c = Math.max(b, Math.min(outS, sp.to));
    const d = Math.min(outS, c + GLIDE);
    if (c - a < GLIDE) continue;
    const close = zoomOn(base, sp.cx, sp.cy, scale);
    keys.push({ t: a, transform: base, ease: "in-out" });
    keys.push({ t: Math.max(b, a + 0.05), transform: close, ease: "hold" });
    keys.push({ t: c, transform: close, ease: "in-out" });
    if (d > c + 0.01) keys.push({ t: d, transform: base });
    lastT = d;
  }
  return keys.map((k) => ({ at: secondsToFlicks(k.t), transform: k.transform, ...(k.ease ? { ease: k.ease } : {}) }));
}

export const useAutoZoom = create<{ busy: boolean; progress: number }>(() => ({ busy: false, progress: 0 }));

/** Activity in a file between two media times (seconds), SCAN_FPS frames a second. */
export async function activityIn(fingerprint: string, from: number, to: number, onProgress?: (f: number) => void): Promise<(Activity | null)[]> {
  const src = await playbackSource(fingerprint);
  if (!src) throw new Error("the file is offline");
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("the picture cannot be decoded");
    const sink = new CanvasSink(track, { width: W, height: H, fit: "fill", poolSize: 2 });
    const ctx = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true })!;
    const times: number[] = [];
    for (let t = from; t < to; t += 1 / SCAN_FPS) times.push(t);
    const out: (Activity | null)[] = [];
    let prev: Uint8Array | null = null;
    let i = 0;
    for await (const f of sink.canvasesAtTimestamps(times)) {
      const t = times[i++]!;
      if (!f) continue;
      ctx.drawImage(f.canvas, 0, 0);
      const rgba = ctx.getImageData(0, 0, W, H).data;
      const grey = new Uint8Array(W * H);
      for (let p = 0; p < W * H; p++) grey[p] = (rgba[p * 4]! * 77 + rgba[p * 4 + 1]! * 150 + rgba[p * 4 + 2]! * 29) >> 8;
      out.push(prev ? activityBetween(prev, grey, W, H, t) : null);
      prev = grey;
      onProgress?.(Math.min(1, (t - from) / Math.max(1e-3, to - from)));
    }
    return out;
  } finally {
    input.dispose?.();
  }
}

function selectedVideoClip(): ClipView | null {
  const view = useProject.getState().session?.view();
  const sel = useSelection.getState();
  const id = sel.clip ?? sel.clips[0];
  for (const t of view?.tracks ?? []) {
    if (t.kind !== "video") continue;
    const c = t.clips.find((x) => x.id === id);
    if (c && !c.title && !c.adjustment && !c.freeze) return c;
  }
  return null;
}

/** Zoom in on the action in the selected screen recording (one undo step). Returns the number of zooms. */
export async function autoZoomSelected(): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useAutoZoom.getState().busy) return 0;
  const c = selectedVideoClip();
  const media = c && session.view().media.find((m) => m.id === c.media);
  if (!c || !media || media.still) {
    useProject.setState({ notice: "Select a screen recording (a video clip) to zoom in on the action" });
    return 0;
  }
  if (c.reversed) {
    useProject.setState({ notice: "Auto zoom works on clips that play forwards" });
    return 0;
  }
  const from = flicksToSeconds(c.sourceIn);
  const to = from + (flicksToSeconds(c.duration) * (c.speed ?? 1000)) / 1000;
  useAutoZoom.setState({ busy: true, progress: 0 });
  useProject.setState({ notice: "Looking for the action…" });
  try {
    const samples = await activityIn(media.fingerprint, from, to, (p) => useAutoZoom.setState({ progress: p }));
    const now = session.view().tracks.flatMap((t) => t.clips).find((x) => x.id === c.id);
    if (!now || now.sourceIn !== c.sourceIn || now.duration !== c.duration) {
      useProject.setState({ notice: "The clip changed while looking; try again" });
      return 0;
    }
    const spans = planZooms(samples);
    const keys = zoomKeys(now, spans);
    if (keys.length === 0) {
      useProject.setState({ notice: "No focused action found to zoom in on" });
      return 0;
    }
    session.setManyTransformKeys([[c.id, keys]], "Auto zoom");
    const n = keys.filter((k) => k.ease === "hold").length;
    useProject.setState({ notice: `Zoomed in ${n} time${n === 1 ? "" : "s"}; fine-tune the zooms on the Motion page` });
    return n;
  } catch (e) {
    useProject.setState({ notice: `Could not auto zoom: ${e instanceof Error ? e.message : String(e)}` });
    return 0;
  } finally {
    useAutoZoom.setState({ busy: false, progress: 0 });
  }
}
