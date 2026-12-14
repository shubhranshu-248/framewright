/**
 * Smooth slow motion (ADR-018): RIFE 4.6 makes the frame between two decoded
 * frames at any point in between, so slowed-down clips export with real
 * in-between motion instead of repeated or cross-faded frames. Runs where the
 * export runs, on WebGPU when there is one, else the processor; if the model
 * cannot load or run, the export falls back to frame blending.
 */
import type { InferenceSession, Tensor } from "onnxruntime-web";
import { makeCanvas } from "../player/canvas";
import { fromPaddedPlanar, padUp, toPaddedPlanar } from "./interpolate-frames";
import { detectHardware, INTERPOLATE_MODEL, matteDeviceFor } from "./models";
import { ortEngineUrls } from "./ort-runtime";

type Ort = typeof import("onnxruntime-web");
type Canvas = HTMLCanvasElement | OffscreenCanvas;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

let loading: Promise<{ ort: Ort; session: InferenceSession }> | null = null;
/** The model could not be loaded or run here; stop trying until the page reloads. */
let failed = false;

/** The model ships with the app, next to the page. */
function modelUrl(): string {
  return new URL(import.meta.env.BASE_URL + INTERPOLATE_MODEL.file, self.location.href).href;
}

async function load(gpu: boolean): Promise<{ ort: Ort; session: InferenceSession }> {
  const ort = (await import("onnxruntime-web/webgpu")) as unknown as Ort;
  ort.env.wasm.wasmPaths = await ortEngineUrls(ort.env.versions.web!);
  const r = await fetch(modelUrl());
  if (!r.ok) throw new Error(`Failed to fetch the interpolation model: HTTP ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const providers = gpu ? [{ name: "webgpu", preferredLayout: "NCHW" }, "wasm"] : ["wasm"];
  const session = await ort.InferenceSession.create(bytes, { executionProviders: providers as never });
  return { ort, session };
}

/** Null until the first use decides; false once the graphics card has failed. */
let onGpu: boolean | null = null;

function interpolator(): Promise<{ ort: Ort; session: InferenceSession }> {
  // Like the mattes: a graphics card of its own runs it; an iGPU or a
  // software adapter is slower than the processor.
  loading ??= (async () => {
    onGpu ??= matteDeviceFor(await detectHardware()) === "webgpu";
    return load(onGpu);
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

function ctx2d(c: Canvas): Ctx2D {
  return c.getContext("2d", { willReadFrequently: true }) as Ctx2D;
}

/** The last pair's tensors, reused while several in-betweens share it. */
let pair: { key: string; a: Tensor; b: Tensor; W: number; H: number } | null = null;

function planarOf(src: CanvasImageSource, w: number, h: number, W: number, H: number): Float32Array {
  const c = makeCanvas(w, h);
  const ctx = ctx2d(c);
  ctx.drawImage(src, 0, 0, w, h);
  return toPaddedPlanar(ctx.getImageData(0, 0, w, h).data, w, h, W, H);
}

async function run(key: string, a: CanvasImageSource, b: CanvasImageSource, w: number, h: number, t: number): Promise<Uint8ClampedArray> {
  const { ort, session } = await interpolator();
  const W = padUp(w, INTERPOLATE_MODEL.multiple);
  const H = padUp(h, INTERPOLATE_MODEL.multiple);
  if (!pair || pair.key !== key || pair.W !== W || pair.H !== H) {
    pair?.a.dispose();
    pair?.b.dispose();
    pair = {
      key,
      W,
      H,
      a: new ort.Tensor("float32", planarOf(a, w, h, W, H), [1, 3, H, W]),
      b: new ort.Tensor("float32", planarOf(b, w, h, W, H), [1, 3, H, W]),
    };
  }
  const tt = new ort.Tensor("float32", new Float32Array([t]), [1, 1, 1, 1]);
  const res = await session.run({ img0: pair.a, img1: pair.b, t: tt });
  const y = res.frame!;
  const px = fromPaddedPlanar((await y.getData()) as Float32Array, W, H, w, h);
  tt.dispose();
  y.dispose();
  return px;
}

/**
 * The frame at `t` (0..1) of the way from `a` to `b` (both `w`×`h`), drawn
 * into `into` when it fits, else a new canvas. `key` names the pair so its
 * pixels are read once. Null when the model is not available here.
 */
export async function inBetween(key: string, a: CanvasImageSource, b: CanvasImageSource, w: number, h: number, t: number, into?: Canvas): Promise<Canvas | null> {
  if (failed) return null;
  let px: Uint8ClampedArray;
  try {
    px = await run(key, a, b, w, h, t);
  } catch (e) {
    if (!onGpu) {
      failed = true;
      console.warn("Smooth slow motion is off for this export:", e);
      return null;
    }
    // The graphics card could not run it: try once more on the processor.
    onGpu = false;
    loading = null;
    pair = null;
    return inBetween(key, a, b, w, h, t, into);
  }
  const c = into && into.width === w && into.height === h ? into : makeCanvas(w, h);
  ctx2d(c).putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return c;
}

/** Whether the interpolator gave up (the export then blended frames instead). */
export function interpolatorFailed(): boolean {
  return failed;
}
