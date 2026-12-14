/**
 * The AI upscaler (ADR-017) for export: pictures smaller than the frame go
 * through Real-ESRGAN general x4v3 in tiles, then are fitted into the frame,
 * instead of being stretched. Runs where the export runs (its worker, or the
 * page), on WebGPU when there is one, else the processor.
 */
import type { InferenceSession } from "onnxruntime-web";
import { makeCanvas } from "../player/canvas";
import { containRect } from "../player/pictures";
import { UPSCALE_MODEL } from "./models";
import { writeManifest } from "./opfs-cache";
import { modelBytes, ortEngineUrls } from "./ort-runtime";
import { needsUpscale, tilesFor, toPlanar, writeTile } from "./upscale-tiles";

type Ort = typeof import("onnxruntime-web");
type Canvas = HTMLCanvasElement | OffscreenCanvas;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

let loading: Promise<{ ort: Ort; session: InferenceSession }> | null = null;
/** The model could not be loaded or run here; stop trying until the page reloads. */
let failed = false;

async function load(): Promise<{ ort: Ort; session: InferenceSession }> {
  const ort = (await import("onnxruntime-web/webgpu")) as unknown as Ort;
  ort.env.wasm.wasmPaths = await ortEngineUrls(ort.env.versions.web!);
  const bytes = await modelBytes(UPSCALE_MODEL.url);
  const gpu = typeof navigator !== "undefined" && "gpu" in navigator;
  const providers = gpu ? [{ name: "webgpu", preferredLayout: "NCHW" }, "wasm"] : ["wasm"];
  const session = await ort.InferenceSession.create(bytes, { executionProviders: providers as never });
  await writeManifest(UPSCALE_MODEL.dir, `Upscaling: ${UPSCALE_MODEL.name}`, UPSCALE_MODEL.licence).catch(() => 0);
  return { ort, session };
}

function upscaler(): Promise<{ ort: Ort; session: InferenceSession }> {
  loading ??= load().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

function ctx2d(c: Canvas): Ctx2D {
  return c.getContext("2d", { willReadFrequently: true }) as Ctx2D;
}

/** `src` (`w`×`h`) four times larger, through the model tile by tile. */
async function upscale4(src: CanvasImageSource, w: number, h: number): Promise<Canvas> {
  const { ort, session } = await upscaler();
  const k = UPSCALE_MODEL.factor;
  const input = makeCanvas(w, h);
  const ic = ctx2d(input);
  ic.drawImage(src, 0, 0, w, h);
  const px = ic.getImageData(0, 0, w, h).data;
  let seeThrough = false;
  for (let i = 3; i < px.length; i += 4) {
    if (px[i]! < 255) {
      seeThrough = true;
      break;
    }
  }
  const W = w * k;
  const H = h * k;
  const out = makeCanvas(W, H);
  const oc = ctx2d(out);
  // Logos keep their transparent areas: alpha from a smooth stretch of the input.
  let alphaOf: ((x: number, y: number) => number) | undefined;
  if (seeThrough) {
    oc.imageSmoothingQuality = "high";
    oc.drawImage(src, 0, 0, W, H);
    const a = oc.getImageData(0, 0, W, H).data;
    alphaOf = (x, y) => a[(y * W + x) * 4 + 3]!;
  }
  const dest = new Uint8ClampedArray(W * H * 4);
  const name = session.inputNames[0]!;
  for (const t of tilesFor(w, h)) {
    const area = ic.getImageData(t.rx, t.ry, t.rw, t.rh).data;
    const tensor = new ort.Tensor("float32", toPlanar(area, t.rw, t.rh), [1, 3, t.rh, t.rw]);
    const res = await session.run({ [name]: tensor });
    const y = res[session.outputNames[0]!]!;
    writeTile(dest, W, t, (await y.getData()) as Float32Array, k, alphaOf);
    tensor.dispose();
    y.dispose();
  }
  oc.clearRect(0, 0, W, H);
  oc.putImageData(new ImageData(dest, W, H), 0, 0);
  return out;
}

/**
 * `src` fitted whole into a `width`×`height` transparent frame, upscaled by
 * the model on the way when the frame would stretch it. Into `into` when
 * given (reused per clip), else a new canvas.
 */
export async function upscaleInto(src: CanvasImageSource, w: number, h: number, width: number, height: number, into?: Canvas): Promise<Canvas> {
  const c = into && into.width === width && into.height === height ? into : makeCanvas(width, height);
  let big: Canvas | null = null;
  if (!failed && needsUpscale(w, h, width, height)) {
    try {
      big = await upscale4(src, w, h);
    } catch (e) {
      // Offline or no room for the model: the export goes on, stretched as before.
      failed = true;
      console.warn("Upscaling is off for this export:", e);
    }
  }
  const ctx = ctx2d(c);
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(big ?? src, ...containRect(w, h, width, height));
  return c;
}

/** Whether the upscaler gave up (the export then stretched instead). */
export function upscalerFailed(): boolean {
  return failed;
}
