import { flicksToSeconds, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";
import type { FaceTrack, FacesMessage, FacesRequest } from "../ai/faces-protocol";
import { facesName } from "../ai/matte-pack";
import { detectDevice } from "../ai/models";
import { faceTrack, forgetFaces, knownFaces } from "../player/faces";
import { clipSpan } from "./mattes";
import { exportSource } from "./media-files";
import { useProject } from "./project";

/** Face finding jobs by clip id: running or failed. */
export type FaceJob = { stage: "loading"; loaded: number; total: number } | { stage: "working"; done: number; total: number } | { stage: "error"; message: string };

export const useFaces = create<{ jobs: Record<string, FaceJob>; ready: Record<string, number> }>(() => ({ jobs: {}, ready: {} }));

const workers = new Map<string, Worker>();

function setJob(clip: string, job: FaceJob | null): void {
  useFaces.setState((s) => {
    const jobs = { ...s.jobs };
    if (job) jobs[clip] = job;
    else delete jobs[clip];
    return { jobs };
  });
}

/** True when the faces were found over the whole of [from, to]. */
export function facesCover(t: Pick<FaceTrack, "fps" | "from" | "frames"> | null, from: number, to: number): boolean {
  if (!t) return false;
  const end = t.from + (t.frames.length - 1) / t.fps;
  return from >= t.from - 0.5 / t.fps && to <= end + 0.5 / t.fps;
}

/** How many faces a track found at most at once (for the Inspector's summary). */
export function mostFaces(t: Pick<FaceTrack, "frames">): number {
  return t.frames.reduce((n, f) => Math.max(n, f.length / 4), 0);
}

export async function clipFaces(view: ProjectView, c: ClipView): Promise<FaceTrack | null> {
  const m = view.media.find((x) => x.id === c.media);
  if (!m) return null;
  const t = await faceTrack(facesName(m.fingerprint));
  const [from, to] = clipSpan(c, flicksToSeconds(m.duration));
  return t && facesCover(t, from, to) ? t : null;
}

/** Find the faces in a clip's source range in a worker (once; the result is cached per media file). */
export async function findFaces(clipId: string): Promise<boolean> {
  const view = useProject.getState().session?.view();
  const c = view?.tracks.flatMap((t) => t.clips).find((x) => x.id === clipId);
  const m = c && view?.media.find((x) => x.id === c.media);
  if (!c || !m || !view || workers.has(clipId)) return false;
  if (await clipFaces(view, c)) return true;
  const src = await exportSource(m.fingerprint);
  if (!src || src.proxy) {
    setJob(clipId, { stage: "error", message: "The original file is offline; relink it to blur faces" });
    return false;
  }
  const name = facesName(m.fingerprint);
  const [from, to] = clipSpan(c, flicksToSeconds(m.duration));
  const old = await faceTrack(name);
  const span: [number, number] = old ? [Math.min(from, old.from), Math.max(to, old.from + (old.frames.length - 1) / old.fps)] : [from, to];
  const device = await detectDevice();
  const w = new Worker(new URL("../ai/faces.worker.ts", import.meta.url), { type: "module" });
  workers.set(clipId, w);
  setJob(clipId, { stage: "loading", loaded: 0, total: 1 });
  return new Promise<boolean>((resolve) => {
    const end = (ok: boolean) => {
      w.terminate();
      workers.delete(clipId);
      resolve(ok);
    };
    w.onerror = (e) => {
      setJob(clipId, { stage: "error", message: e.message || "face finding stopped" });
      end(false);
    };
    w.onmessage = (e: MessageEvent<FacesMessage>) => {
      const msg = e.data;
      if (msg.type === "loading") setJob(clipId, { stage: "loading", loaded: msg.loaded, total: msg.total });
      else if (msg.type === "progress") setJob(clipId, { stage: "working", done: msg.done, total: msg.total });
      else if (msg.type === "done") {
        forgetFaces(name);
        knownFaces.set(name, msg.track);
        setJob(clipId, null);
        useFaces.setState((s) => ({ ready: { ...s.ready, [name]: (s.ready[name] ?? 0) + 1 } }));
        const n = mostFaces(msg.track);
        useProject.setState({ notice: n ? `Blurring up to ${n} face${n === 1 ? "" : "s"} at once` : "No faces found in this clip" });
        void import("../player/playback-store").then((p) => p.player()?.refresh());
        end(true);
      } else {
        setJob(clipId, { stage: "error", message: /fetch|network/i.test(msg.message) ? "Could not download the face finder. Check the internet connection and try again." : msg.message });
        end(false);
      }
    };
    const req: FacesRequest = { type: "run", device, file: src.blob, from: span[0], to: span[1], pack: name };
    w.postMessage(req);
  });
}

export function cancelFaces(clipId: string): void {
  workers.get(clipId)?.terminate();
  workers.delete(clipId);
  setJob(clipId, null);
}
