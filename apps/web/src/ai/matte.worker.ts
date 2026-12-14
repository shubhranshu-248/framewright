/// <reference lib="webworker" />
/**
 * Background removal off the UI thread (section 9): decodes the clip's
 * frames, runs a matting model on each, and writes the mattes (WebP with
 * the matte in alpha) into one OPFS pack plus an index. Cancel is
 * terminate(); the pack is only written once every frame is done.
 */
import { AutoModel, AutoProcessor, RawImage, SamModel, env, type PreTrainedModel, type Processor, type Tensor } from "@huggingface/transformers";
import type { MatteIndex, MatteMessage, MatteRequest } from "./matte-protocol";
import { matteModel, RUNTIME } from "./models";
import { opfsCache, writeManifest } from "./opfs-cache";
import { followMask, maskArea, mediaPoint, promptPoints, walkOrder, wholeMask } from "./object-track";

declare const self: DedicatedWorkerGlobalScope;

env.allowLocalModels = false;
env.useBrowserCache = false;
env.useCustomCache = true;
env.customCache = opfsCache;

const post = (m: MatteMessage) => self.postMessage(m);

/** Mattes are stored no bigger than this on their long side; the picture's edges are smoothed when scaled up. */
const LONG_SIDE = 640;

let loaded: { key: string; model: PreTrainedModel; processor: Processor } | null = null;

async function load(req: MatteRequest) {
  const key = `${req.kind}/${req.device}`;
  if (loaded?.key === key) return loaded;
  // One model at a time: free the other kind's GPU memory first.
  if (loaded) {
    await loaded.model.dispose().catch(() => undefined);
    loaded = null;
  }
  const m = matteModel(req.kind);
  const files = m.files[req.device];
  if (!files) throw new Error(`${m.label} needs a graphics card with WebGPU`);
  const progress = new Map<string, { loaded: number; total: number }>();
  const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status !== "progress" || !p.file) return;
    progress.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
    let l = 0;
    let t = 0;
    for (const v of progress.values()) {
      l += v.loaded;
      t += v.total;
    }
    post({ type: "loading", loaded: l, total: Math.max(t, files.bytes) });
  };
  // ONNX Runtime's WebGPU provider defaults to the NHWC layout, which gives
  // MODNet broken mattes (holes, half a head); NCHW matches the processor.
  const session_options = req.device === "webgpu" ? { executionProviders: [{ name: "webgpu", preferredLayout: "NCHW" }] } : undefined;
  const Model = req.kind === "object" ? SamModel : AutoModel;
  const model = await Model.from_pretrained(m.repo, { device: req.device, dtype: files.dtype as never, progress_callback, ...(session_options ? { session_options } : {}) } as never);
  const processor = await AutoProcessor.from_pretrained(m.repo, { progress_callback } as never);
  loaded = { key, model, processor };
  await writeManifest(m.dir, `Background removal: ${m.label} (${m.repo.split("/")[1]})`, m.licence).catch(() => 0);
  if (req.device === "wasm") await writeManifest(RUNTIME.dir, RUNTIME.name, RUNTIME.licence).catch(() => 0);
  return loaded;
}

/** Write the finished pack and its index, then report it. */
async function save(req: MatteRequest, parts: Blob[], index: Omit<MatteIndex, "offsets">): Promise<void> {
  const offsets = [0];
  for (const p of parts) offsets.push(offsets[offsets.length - 1]! + p.size);
  const full: MatteIndex = { ...index, offsets };
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("mattes", { create: true });
  const w = await (await root.getFileHandle(`${req.pack}.bin`, { create: true })).createWritable();
  await w.write(new Blob(parts));
  await w.close();
  const j = await (await root.getFileHandle(`${req.pack}.json`, { create: true })).createWritable();
  await j.write(JSON.stringify(full));
  await j.close();
  post({ type: "done", index: full });
}

/**
 * A picked object: Segment Anything, prompted with the click on the frame it
 * was made on (keeping the whole thing rather than a part), then on each next
 * frame with points spread inside the last mask, keeping the candidate that
 * overlaps it most (or the last mask when none does), forwards to the end and
 * back to the start. Worked at up to OBJECT_FPS: the image encoder is the
 * slow part and the mask moves little between those frames.
 */
/** Frames a second a picked object is followed at. */
const OBJECT_FPS = 15;

async function runObject(req: MatteRequest): Promise<void> {
  const point = req.point;
  if (!point) throw new Error("no object was picked");
  const { model, processor } = await load(req);
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(req.file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("the picture cannot be decoded");
    const stats = await track.computePacketStats(120);
    const fps = Math.min(OBJECT_FPS, Math.max(1, Math.round(stats.averagePacketRate || 30)));
    const aspect = track.displayWidth / Math.max(1, track.displayHeight);
    const width = aspect >= 1 ? LONG_SIDE : Math.round(LONG_SIDE * aspect);
    const height = aspect >= 1 ? Math.round(LONG_SIDE / aspect) : LONG_SIDE;
    const sink = new CanvasSink(track, { width, height, fit: "fill", poolSize: 2 });
    const start = Math.floor(req.from * fps);
    const last = Math.ceil(req.to * fps);
    const count = Math.max(1, last - start + 1);
    const picked = Math.round(point.at * fps) - start;
    const order = walkOrder(count, picked);
    const out = new OffscreenCanvas(width, height);
    const ctx = out.getContext("2d")!;
    const image: ImageData = new ImageData(width, height);
    image.data.fill(255);
    const parts: Blob[] = new Array(count);
    const click = mediaPoint(point.x, point.y, point.frameAspect, aspect);
    let prev: Uint8Array | null = null;
    // Where the forward pass started from, for the backward pass.
    let firstMask: Uint8Array | null = null;
    let done = 0;
    for (const i of order) {
      // The backward pass starts again from the picked frame's mask, not the last frame's.
      if (i === picked - 1) prev = firstMask;
      const frame = await sink.getCanvas((start + i) / fps);
      ctx.clearRect(0, 0, width, height);
      if (frame) {
        const raw = RawImage.fromCanvas(frame.canvas as OffscreenCanvas);
        const pts = prev ? promptPoints(prev, width, height) : [];
        const prompt = pts.length ? pts : [click];
        const inputs = (await processor(raw, { input_points: [[prompt.map((q) => [q.x * width, q.y * height])]], input_labels: [[prompt.map(() => 1)]] })) as Record<string, unknown> & {
          original_sizes: [number, number][];
          reshaped_input_sizes: [number, number][];
        };
        const outputs = (await model(inputs as never)) as { pred_masks: Tensor; iou_scores: Tensor };
        const masks = (await (processor as unknown as { post_process_masks: (...a: unknown[]) => Promise<Tensor[]> }).post_process_masks(
          outputs.pred_masks,
          inputs.original_sizes,
          inputs.reshaped_input_sizes,
        ))[0]!;
        const [mh, mw] = masks.dims.slice(-2) as [number, number];
        const all = masks.data as Uint8Array;
        const n = Math.floor(all.length / (mw * mh));
        const cands = Array.from({ length: n }, (_, k) => all.subarray(k * mw * mh, (k + 1) * mw * mh));
        let mask: Uint8Array | null;
        if (!prev) {
          mask = cands[wholeMask(outputs.iou_scores.data as ArrayLike<number>, cands.map(maskArea))] ?? null;
        } else {
          const k = followMask(cands, prev);
          mask = k >= 0 ? cands[k]! : prev;
        }
        if (mask) {
          const px = image.data;
          for (let k = 0; k < mw * mh && k < width * height; k++) px[k * 4 + 3] = mask[k] ? 255 : 0;
          ctx.putImageData(image, 0, 0);
          prev = Uint8Array.from(mask);
          if (i === picked) firstMask = prev;
        }
      }
      parts[i] = await out.convertToBlob({ type: "image/webp", quality: 0.9 });
      done++;
      if (done % 5 === 0 || done === count) post({ type: "progress", done, total: count });
    }
    await save(req, parts, { version: 1, kind: req.kind, fps, from: start / fps, count, width, height });
  } finally {
    input.dispose();
  }
}

async function run(req: MatteRequest): Promise<void> {
  if (req.kind === "object") return runObject(req);
  const { model, processor } = await load(req);
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(req.file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("the picture cannot be decoded");
    const stats = await track.computePacketStats(120);
    const fps = Math.min(30, Math.max(1, Math.round(stats.averagePacketRate || 30)));
    const aspect = track.displayWidth / Math.max(1, track.displayHeight);
    const width = aspect >= 1 ? LONG_SIDE : Math.round(LONG_SIDE * aspect);
    const height = aspect >= 1 ? Math.round(LONG_SIDE / aspect) : LONG_SIDE;
    // Frames go to the model at about its own size; the processor resizes the rest of the way.
    const sink = new CanvasSink(track, { width: width * 2, height: height * 2, fit: "fill", poolSize: 2 });
    const start = Math.floor(req.from * fps);
    const last = Math.ceil(req.to * fps);
    const times = Array.from({ length: Math.max(1, last - start + 1) }, (_, i) => (start + i) / fps);
    const out = new OffscreenCanvas(width, height);
    const ctx = out.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    // The matte at the model's own size; the canvas scales it (much quicker than resizing in JS).
    let small: { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D; image: ImageData } | null = null;
    const parts: Blob[] = [];
    const offsets = [0];
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if (frame) {
        const image = RawImage.fromCanvas(frame.canvas as OffscreenCanvas);
        const { pixel_values } = (await processor(image)) as { pixel_values: Tensor };
        // MODNet names its input "input", BiRefNet "input_image".
        const outputs = (await model({ [req.kind === "subject" ? "input_image" : "input"]: pixel_values } as never)) as Record<string, Tensor>;
        let t = Object.values(outputs)[0]!;
        if (req.kind === "subject") t = t.sigmoid();
        const first = (t as unknown as Tensor[])[0]!;
        const dims = first.dims;
        const mw = dims[dims.length - 1]!;
        const mh = dims[dims.length - 2]!;
        if (!small || small.canvas.width !== mw || small.canvas.height !== mh) {
          const canvas: OffscreenCanvas = new OffscreenCanvas(mw, mh);
          const blank: ImageData = new ImageData(mw, mh);
          blank.data.fill(255);
          small = { canvas, ctx: canvas.getContext("2d")!, image: blank };
        }
        const data = first.data as ArrayLike<number>;
        const px: Uint8ClampedArray = small.image.data;
        for (let p = 0; p < mw * mh; p++) {
          const v = data[p]!;
          px[p * 4 + 3] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
        }
        small.ctx.putImageData(small.image, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(small.canvas, 0, 0, width, height);
      } else ctx.clearRect(0, 0, width, height);
      const blob = await out.convertToBlob({ type: "image/webp", quality: 0.9 });
      parts.push(blob);
      offsets.push(offsets[offsets.length - 1]! + blob.size);
      i++;
      if (i % 5 === 0 || i === times.length) post({ type: "progress", done: i, total: times.length });
    }
    const index: MatteIndex = { version: 1, kind: req.kind, fps, from: start / fps, count: parts.length, width, height, offsets };
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("mattes", { create: true });
    const w = await (await root.getFileHandle(`${req.pack}.bin`, { create: true })).createWritable();
    await w.write(new Blob(parts));
    await w.close();
    const j = await (await root.getFileHandle(`${req.pack}.json`, { create: true })).createWritable();
    await j.write(JSON.stringify(index));
    await j.close();
    post({ type: "done", index });
  } finally {
    input.dispose();
  }
}

self.onmessage = (e: MessageEvent<MatteRequest>) => {
  if (e.data?.type !== "run") return;
  run(e.data).catch((err: unknown) => post({ type: "error", message: err instanceof Error ? err.message : String(err) }));
};
