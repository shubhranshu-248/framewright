import { flicksToSeconds, secondsToFlicks, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { playbackSource } from "./media-files";

/**
 * Scene-cut detection (8.7): the clip's picture is decoded small, each frame
 * is reduced to a colour histogram, and a cut is where neighbouring frames
 * differ far more than the shot around them does. The clip is then split at
 * every cut in one undo step.
 */

/** Bins per colour channel. */
const BINS = 8;
/** Analysis frame size: small is fast and ignores grain. */
const W = 64;
const H = 36;

/** A frame's red, green and blue histograms, each summing to 1. */
export function histogram(rgba: Uint8ClampedArray): Float32Array {
  const h = new Float32Array(BINS * 3);
  const n = rgba.length / 4;
  for (let i = 0; i < rgba.length; i += 4) {
    h[(rgba[i]! * BINS) >> 8]! += 1;
    h[BINS + ((rgba[i + 1]! * BINS) >> 8)]! += 1;
    h[2 * BINS + ((rgba[i + 2]! * BINS) >> 8)]! += 1;
  }
  for (let i = 0; i < h.length; i++) h[i]! /= n;
  return h;
}

/** How different two frames look, 0 (same colours) to 1 (nothing shared). */
export function difference(a: Float32Array, b: Float32Array): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i]! - b[i]!);
  return d / 6;
}

export interface CutOptions {
  /** A jump must be at least this big (0..1). */
  threshold?: number;
  /** ...and this many times the usual change around it. */
  contrast?: number;
  /** Shortest shot, seconds. */
  minShot?: number;
}

/**
 * Times of cuts in a run of frames: for each frame, the difference from the
 * one before. A cut is a jump above `threshold` that also stands well above
 * the usual change in the second before it and in the second after it (so
 * fast motion within a shot is not taken for cuts).
 */
export function findCuts(frames: readonly { t: number; diff: number }[], o: CutOptions = {}): number[] {
  const threshold = o.threshold ?? 0.3;
  const contrast = o.contrast ?? 3;
  const minShot = o.minShot ?? 0.5;
  const cuts: number[] = [];
  let last = -Infinity;
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i]!;
    if (f.diff < threshold || f.t - last < minShot) continue;
    // Compare with the second before and the second after separately, so
    // the start of a fast pan (busy after, calm before) is not a cut.
    const before: number[] = [];
    const after: number[] = [];
    for (let j = i - 1; j >= 0 && f.t - frames[j]!.t <= 1; j--) before.push(frames[j]!.diff);
    for (let j = i + 1; j < frames.length && frames[j]!.t - f.t <= 1; j++) after.push(frames[j]!.diff);
    if (f.diff < contrast * Math.max(median(before), median(after))) continue;
    // A cut is one sharp jump; a pan or a flash changes the frames around it too.
    const near = Math.max(frames[i - 1]?.diff ?? 0, frames[i + 1]?.diff ?? 0);
    if (f.diff < 2 * near) continue;
    cuts.push(f.t);
    last = f.t;
  }
  return cuts;
}

function median(v: number[]): number {
  if (!v.length) return 0;
  v.sort((a, b) => a - b);
  return v[v.length >> 1]!;
}

export const useSceneCuts = create<{ busy: boolean; progress: number }>(() => ({ busy: false, progress: 0 }));

/** Cuts in a file between two media times, seconds into the file. */
export async function sceneCutsIn(fingerprint: string, from: number, to: number, onProgress?: (f: number) => void, signal?: AbortSignal): Promise<number[]> {
  const src = await playbackSource(fingerprint);
  if (!src) throw new Error("the file is offline");
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("the picture cannot be decoded");
    const sink = new CanvasSink(track, { width: W, height: H, fit: "fill", poolSize: 2 });
    const scratch = new OffscreenCanvas(W, H);
    const ctx = scratch.getContext("2d", { willReadFrequently: true })!;
    const frames: { t: number; diff: number }[] = [];
    let prev: Float32Array | null = null;
    for await (const f of sink.canvases(from, to)) {
      if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
      ctx.drawImage(f.canvas, 0, 0);
      const h = histogram(ctx.getImageData(0, 0, W, H).data);
      frames.push({ t: f.timestamp, diff: prev ? difference(prev, h) : 0 });
      prev = h;
      onProgress?.(Math.min(1, (f.timestamp - from) / Math.max(1e-3, to - from)));
    }
    return findCuts(frames);
  } finally {
    input.dispose?.();
  }
}

/** Timeline times (flicks) of a clip's cuts given media times, inside the clip only. */
export function cutsOnTimeline(c: Pick<ClipView, "start" | "sourceIn" | "duration" | "speed">, mediaCuts: readonly number[]): number[] {
  const speed = (c.speed ?? 1000) / 1000;
  const start = flicksToSeconds(c.start);
  const sIn = flicksToSeconds(c.sourceIn);
  const len = flicksToSeconds(c.duration);
  return mediaCuts
    .map((m) => start + (m - sIn) / speed)
    .filter((t) => t > start + 0.05 && t < start + len - 0.05)
    .map((t) => secondsToFlicks(t));
}

function selectedVideoClip(view: ProjectView): ClipView | null {
  const sel = useSelection.getState();
  const id = sel.clip ?? sel.clips[0];
  for (const t of view.tracks) {
    if (t.kind !== "video") continue;
    const c = t.clips.find((x) => x.id === id);
    if (c && !c.title && !c.adjustment && !c.freeze) return c;
  }
  return null;
}

/** Find the shots in the selected clip and split it at each cut (one undo step). */
export function splitSelectedAtSceneCuts(): Promise<number> {
  return sceneCutsOfSelected("split");
}

/** Find the shots in the selected clip and put a marker at each cut (one undo step), leaving the clip whole. */
export function markSelectedSceneCuts(): Promise<number> {
  return sceneCutsOfSelected("mark");
}

/** Marker names for cuts: "Shot 2", "Shot 3"… (the clip's start is shot 1). */
export function shotNames(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `Shot ${i + 2}`);
}

async function sceneCutsOfSelected(mode: "split" | "mark"): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useSceneCuts.getState().busy) return 0;
  const view = session.view();
  const c = selectedVideoClip(view);
  const media = c && view.media.find((m) => m.id === c.media);
  if (!c || !media || media.still) {
    useProject.setState({ notice: "Select a video clip to find its scene cuts" });
    return 0;
  }
  const speed = (c.speed ?? 1000) / 1000;
  const from = flicksToSeconds(c.sourceIn);
  const to = from + flicksToSeconds(c.duration) * speed;
  useSceneCuts.setState({ busy: true, progress: 0 });
  useProject.setState({ notice: "Finding scene cuts…" });
  try {
    // A reversed clip's source times count back from the end of the file.
    const total = flicksToSeconds(media.duration);
    const real = c.reversed ? [total - to, total - from] : [from, to];
    const found = await sceneCutsIn(media.fingerprint, real[0]!, real[1]!, (p) => useSceneCuts.setState({ progress: p }));
    const cuts = c.reversed ? found.map((m) => total - m).reverse() : found;
    // The clip may have changed while we looked.
    const now = session.view();
    const still = now.tracks.flatMap((t) => t.clips).find((x) => x.id === c.id);
    if (!still || still.sourceIn !== c.sourceIn || still.duration !== c.duration || still.start !== c.start) {
      useProject.setState({ notice: "The clip changed while looking for cuts; try again" });
      return 0;
    }
    const times = cutsOnTimeline(c, cuts);
    if (!times.length) {
      useProject.setState({ notice: "No scene cuts found in this clip" });
      return 0;
    }
    const n = `${times.length} scene cut${times.length === 1 ? "" : "s"}`;
    if (mode === "mark") {
      const names = shotNames(times.length);
      session.addMarkers(times.map((at, i) => ({ at, name: names[i]! })));
      useProject.setState({ notice: `Marked ${n}` });
    } else {
      session.splitClipAt(c.id, times);
      useProject.setState({ notice: `Split at ${n}` });
    }
    return times.length;
  } catch (err) {
    useProject.setState({ notice: `Could not find scene cuts: ${err instanceof Error ? err.message : String(err)}` });
    return 0;
  } finally {
    useSceneCuts.setState({ busy: false, progress: 0 });
  }
}
