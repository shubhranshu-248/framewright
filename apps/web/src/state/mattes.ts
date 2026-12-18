import { flicksToSeconds, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";
import type { MatteIndex, MatteMessage, MatteRequest } from "../ai/matte-protocol";
import { forget, known, packOf } from "../player/mattes";
import { detectHardware, matteDeviceFor, matteModel } from "../ai/models";
import { cutoutPoint, packName } from "../ai/matte-pack";
import { exportSource } from "./media-files";
import { useProject } from "./project";
import { SerialWorker } from "../ai/serial-worker";
import { aiStart } from "../platform/gate";

/**
 * Background removal (8.6): a matte per frame, worked out once per clip
 * on this device and kept in OPFS (mattes/<fingerprint>.<kind>.bin + .json),
 * then laid over the frame's alpha in the viewer and the export.
 */

export { packName };

/** The media stretch a pack must cover for a clip (its source range, plus a little either side for trims). */
export function clipSpan(c: ClipView, mediaSecs: number): [number, number] {
  const speed = (c.speed ?? 1000) / 1000;
  const into = flicksToSeconds(c.sourceIn);
  const span = flicksToSeconds(c.duration) * speed;
  const from = c.reversed ? mediaSecs - into - span : into;
  return [Math.max(0, from - 0.5), Math.min(mediaSecs, from + span + 0.5)];
}

/** True when the pack has every frame of [from, to]. */
export function covers(index: Pick<MatteIndex, "fps" | "from" | "count"> | null, from: number, to: number): boolean {
  if (!index) return false;
  const end = index.from + (index.count - 1) / index.fps;
  return from >= index.from - 0.5 / index.fps && to <= end + 0.5 / index.fps;
}

// ---- Working mattes out ----------------------------------------------------

export type MatteJob = { stage: "loading"; loaded: number; total: number } | { stage: "working"; done: number; total: number } | { stage: "error"; message: string };

/** Running and failed jobs by clip id; a clip with no entry is idle. */
export const useMattes = create<{ jobs: Record<string, MatteJob>; ready: Record<string, true> }>(() => ({ jobs: {}, ready: {} }));

/** One worker for every clip: the model loads once, and one clip is worked on at a time. */
const worker = new SerialWorker<MatteMessage>(() => new Worker(new URL("../ai/matte.worker.ts", import.meta.url), { type: "module" }));

function setJob(clip: string, job: MatteJob | null): void {
  useMattes.setState((s) => {
    const jobs = { ...s.jobs };
    if (job) jobs[clip] = job;
    else delete jobs[clip];
    return { jobs };
  });
}

/** Does this clip have every matte it needs? */
export async function clipReady(view: ProjectView, c: ClipView): Promise<boolean> {
  const m = view.media.find((x) => x.id === c.media);
  if (!m || !c.cutout) return false;
  const [from, to] = clipSpan(c, flicksToSeconds(m.duration));
  const got = await packOf(packName(m.fingerprint, c.cutout, c.cutoutAt));
  return covers(got?.index ?? null, from, to);
}

/**
 * Work out the mattes for a clip (its whole source range) in a worker.
 * Progress is in useMattes; the viewer picks the result up once done.
 */
export async function analyseClip(clipId: string): Promise<boolean> {
  const session = useProject.getState().session;
  const view = session?.view();
  const c = view?.tracks.flatMap((t) => t.clips).find((x) => x.id === clipId);
  const m = c && view?.media.find((x) => x.id === c.media);
  if (!c?.cutout || !m || worker.has(clipId)) return false;
  const kind = c.cutout;
  const blocked = aiStart("cutout");
  if (blocked) {
    setJob(clipId, { stage: "error", message: blocked });
    return false;
  }
  const src = await exportSource(m.fingerprint);
  if (!src || src.proxy) {
    setJob(clipId, { stage: "error", message: "The original file is offline; relink it to remove the background" });
    return false;
  }
  const model = matteModel(kind);
  if (model.paused) {
    setJob(clipId, { stage: "error", message: `${model.paused}; choose People` });
    return false;
  }
  const best = matteDeviceFor(await detectHardware());
  const device = model.files[best] ? best : "wasm";
  if (!model.files[device]) {
    setJob(clipId, { stage: "error", message: `${model.label} needs a graphics card with WebGPU; try People` });
    return false;
  }
  const [from, to] = clipSpan(c, flicksToSeconds(m.duration));
  // Grow an existing pack rather than lose what it covers.
  const pack = packName(m.fingerprint, kind, c.cutoutAt);
  const picked = cutoutPoint(c.cutoutAt);
  if (kind === "object" && !picked) {
    setJob(clipId, { stage: "error", message: "Click the object to keep in the viewer first" });
    return false;
  }
  const old = (await packOf(pack))?.index;
  const span: [number, number] = old && old.kind === kind ? [Math.min(from, old.from), Math.max(to, old.from + (old.count - 1) / old.fps)] : [from, to];
  setJob(clipId, { stage: "loading", loaded: 0, total: matteModel(kind).files[device]!.bytes });
  const request: MatteRequest = {
    type: "run",
    kind,
    device,
    file: src.blob,
    from: span[0],
    to: span[1],
    pack,
    ...(picked ? { point: { ...picked, frameAspect: view!.width / view!.height } } : {}),
  };
  return worker.run(clipId, {
    request,
    onError: (message) => setJob(clipId, { stage: "error", message: message || "background removal stopped" }),
    onMessage: (msg) => {
      if (msg.type === "loading") setJob(clipId, { stage: "loading", loaded: msg.loaded, total: msg.total });
      else if (msg.type === "progress") setJob(clipId, { stage: "working", done: msg.done, total: msg.total });
      else if (msg.type === "done") {
        forget(pack);
        known.set(pack, msg.index);
        void import("../player/playback-store").then((m) => m.player()?.refresh());
        setJob(clipId, null);
        useMattes.setState((s) => ({ ready: { ...s.ready, [pack]: true } }));
        useProject.setState({ notice: `Background removed (${msg.index.count} frames)` });
        return true;
      } else {
        setJob(clipId, { stage: "error", message: /fetch|network/i.test(msg.message) ? "Could not download the model. Check the internet connection and try again." : msg.message });
        return true;
      }
      return false;
    },
  }).then((ok) => ok && !useMattes.getState().jobs[clipId]);
}

/** Work the mattes out only if the clip does not have them all yet. */
export async function ensureMattes(clipId: string): Promise<boolean> {
  const view = useProject.getState().session?.view();
  const c = view?.tracks.flatMap((t) => t.clips).find((x) => x.id === clipId);
  if (!view || !c) return false;
  return (await clipReady(view, c)) || analyseClip(clipId);
}

export function cancelAnalysis(clipId: string): void {
  worker.cancel(clipId);
  setJob(clipId, null);
}
