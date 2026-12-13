/// <reference lib="webworker" />
/**
 * Face finding for face blur (8.6) off the UI thread: YuNet on ONNX Runtime
 * (WebGPU or the processor) over the clip's frames, ten times a second, at
 * two scales so both small faces in a crowd and close-ups are found.
 */
import * as ort from "onnxruntime-web/webgpu";
import type { FaceTrack, FacesMessage, FacesRequest } from "./faces-protocol";
import { FACE_MODEL } from "./models";
import { modelBytes, ortEngineUrls } from "./ort-runtime";
import { writeManifest } from "./opfs-cache";
import { YUNET_SIZE, decodeYunet, nms, toInput, type FaceBox } from "./yunet";

declare const self: DedicatedWorkerGlobalScope;

const post = (m: FacesMessage) => self.postMessage(m);
const FPS = 10;

let session: ort.InferenceSession | null = null;

async function load(req: FacesRequest): Promise<ort.InferenceSession> {
  if (session) return session;
  ort.env.wasm.wasmPaths = await ortEngineUrls(ort.env.versions.web!);
  const bytes = await modelBytes(FACE_MODEL.url, (loaded, total) => post({ type: "loading", loaded, total }));
  session = await ort.InferenceSession.create(bytes, { executionProviders: req.device === "webgpu" ? ["webgpu", "wasm"] : ["wasm"] });
  await writeManifest(FACE_MODEL.dir, `Face blur: ${FACE_MODEL.name}`, FACE_MODEL.licence).catch(() => 0);
  return session;
}

async function detect(s: ort.InferenceSession, ctx: OffscreenCanvasRenderingContext2D): Promise<FaceBox[]> {
  const px = ctx.getImageData(0, 0, YUNET_SIZE, YUNET_SIZE).data;
  const input = new ort.Tensor("float32", toInput(px), [1, 3, YUNET_SIZE, YUNET_SIZE]);
  const out = await s.run({ [s.inputNames[0]!]: input });
  return decodeYunet(out as never);
}

async function run(req: FacesRequest): Promise<void> {
  const s = await load(req);
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(req.file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("the picture cannot be decoded");
    const aspect = track.displayWidth / Math.max(1, track.displayHeight);
    // The picture fitted into the model's square, from the top left (as OpenCV pads).
    const pw = aspect >= 1 ? YUNET_SIZE : Math.round(YUNET_SIZE * aspect);
    const ph = aspect >= 1 ? Math.round(YUNET_SIZE / aspect) : YUNET_SIZE;
    const sink = new CanvasSink(track, { width: pw, height: ph, fit: "fill", poolSize: 2 });
    const start = Math.floor(req.from * FPS);
    const last = Math.ceil(req.to * FPS);
    const times = Array.from({ length: Math.max(1, last - start + 1) }, (_, i) => (start + i) / FPS);
    const square = new OffscreenCanvas(YUNET_SIZE, YUNET_SIZE);
    const ctx = square.getContext("2d", { willReadFrequently: true })!;
    const frames: number[][] = [];
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      const found: FaceBox[] = [];
      if (frame) {
        // Full size finds faces up to about 300 px; half size finds the close-ups.
        for (const k of [1, 0.5]) {
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, YUNET_SIZE, YUNET_SIZE);
          ctx.drawImage(frame.canvas, 0, 0, pw * k, ph * k);
          for (const b of await detect(s, ctx)) found.push({ ...b, x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k });
        }
      }
      const round = (v: number) => Math.round(v * 10000) / 10000;
      frames.push(nms(found).flatMap((b) => [round(b.x / pw), round(b.y / ph), round(b.w / pw), round(b.h / ph)]));
      i++;
      if (i % 5 === 0 || i === times.length) post({ type: "progress", done: i, total: times.length });
    }
    const result: FaceTrack = { version: 1, aspect, fps: FPS, from: start / FPS, frames };
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("faces", { create: true });
    const w = await (await root.getFileHandle(`${req.pack}.json`, { create: true })).createWritable();
    await w.write(JSON.stringify(result));
    await w.close();
    post({ type: "done", track: result });
  } finally {
    input.dispose();
  }
}

self.onmessage = (e: MessageEvent<FacesRequest>) => {
  if (e.data?.type !== "run") return;
  run(e.data).catch((err: unknown) => post({ type: "error", message: err instanceof Error ? err.message : String(err) }));
};
