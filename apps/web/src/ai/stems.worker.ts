/// <reference lib="webworker" />
/**
 * Voice and music separation (ADR-019) off the UI thread: HT-Demucs on ONNX
 * Runtime over the clip's sound in overlapping 7.8 s segments, keeping
 * either the vocals stem or the sum of the other three.
 */
import { replaceWithConstant } from "./onnx-patch";
import * as ort from "onnxruntime-web/webgpu";
import { STEMS_MODEL, type AsrDevice } from "./models";
import { modelBytes, ortEngineUrls } from "./ort-runtime";
import { writeManifest } from "./opfs-cache";
import { ISTFT, addWeighted, fadeWindow, istftWindowSum, normaliseBy, segmentOf, segmentStarts } from "./stems-plan";
import type { StemsMessage, StemsRequest } from "./stems-protocol";

declare const self: DedicatedWorkerGlobalScope;

const post = (m: StemsMessage, transfer: Transferable[] = []) => self.postMessage(m, transfer);

let session: { device: AsrDevice; s: ort.InferenceSession } | null = null;

async function load(device: AsrDevice): Promise<ort.InferenceSession> {
  if (session?.device === device) return session.s;
  await session?.s.release();
  session = null;
  ort.env.wasm.wasmPaths = await ortEngineUrls(ort.env.versions.web!);
  const bytes = await modelBytes(STEMS_MODEL.url, (loaded, total) => post({ type: "loading", loaded, total }));
  const providers = device === "webgpu" ? [{ name: "webgpu", preferredLayout: "NCHW" }, "wasm"] : ["wasm"];
  // The model's iSTFT normaliser is built in float64, which onnxruntime-web
  // has no kernel for; it is a fixed constant, so swap it in (ADR-019).
  const sum = istftWindowSum();
  const { model } = replaceWithConstant(bytes, ISTFT.tensor, [sum.length], sum, { ifPresent: true });
  const s = await ort.InferenceSession.create(model, { executionProviders: providers as never });
  await writeManifest(STEMS_MODEL.dir, `Voice and music separation: ${STEMS_MODEL.name}`, STEMS_MODEL.licence).catch(() => 0);
  session = { device, s };
  return s;
}

/** One segment through the model: the kept stem, left then right. */
async function separate(s: ort.InferenceSession, l: Float32Array, r: Float32Array, keep: StemsRequest["keep"]): Promise<[Float32Array, Float32Array]> {
  const seg = STEMS_MODEL.segment;
  const mix = new Float32Array(2 * seg);
  mix.set(l, 0);
  mix.set(r, seg);
  const input = new ort.Tensor("float32", mix, [1, 2, seg]);
  const res = await s.run({ [s.inputNames[0]!]: input });
  const out = res[s.outputNames[0]!]!;
  // [1, 4 stems (drums, bass, other, vocals), 2 channels, seg]
  const d = (await out.getData()) as Float32Array;
  input.dispose();
  out.dispose();
  const ch = (stem: number, c: number) => d.subarray((stem * 2 + c) * seg, (stem * 2 + c + 1) * seg);
  if (keep === "voice") return [ch(3, 0).slice(), ch(3, 1).slice()];
  const L = new Float32Array(seg);
  const R = new Float32Array(seg);
  for (const stem of [0, 1, 2]) {
    const a = ch(stem, 0);
    const b = ch(stem, 1);
    for (let i = 0; i < seg; i++) {
      L[i] = L[i]! + a[i]!;
      R[i] = R[i]! + b[i]!;
    }
  }
  return [L, R];
}

function finite(a: Float32Array): boolean {
  for (let i = 0; i < a.length; i += 97) if (!Number.isFinite(a[i]!)) return false;
  return true;
}

async function run(req: StemsRequest): Promise<void> {
  const seg = STEMS_MODEL.segment;
  const n = req.left.length;
  const starts = segmentStarts(n, seg);
  const win = fadeWindow(seg);
  const accL = new Float32Array(n);
  const accR = new Float32Array(n);
  const weightL = new Float32Array(n);
  const weightR = new Float32Array(n);
  let device = req.device;
  let s = await load(device);
  post({ type: "ready", segments: starts.length });
  for (const [i, start] of starts.entries()) {
    const l = segmentOf(req.left, start, seg);
    const r = segmentOf(req.right, start, seg);
    let [L, R] = await separate(s, l, r, req.keep);
    if (device === "webgpu" && !(finite(L) && finite(R))) {
      // Some graphics drivers give NaN for this graph: the processor is slower but exact.
      device = "wasm";
      s = await load(device);
      [L, R] = await separate(s, l, r, req.keep);
    }
    addWeighted(accL, weightL, L, start, win);
    addWeighted(accR, weightR, R, start, win);
    post({ type: "progress", done: i + 1, total: starts.length });
  }
  normaliseBy(accL, weightL);
  normaliseBy(accR, weightR);
  post({ type: "done", left: accL, right: accR }, [accL.buffer, accR.buffer]);
}

self.onmessage = (e: MessageEvent<StemsRequest>) => {
  if (e.data?.type !== "run") return;
  run(e.data).catch((err: unknown) => post({ type: "error", message: err instanceof Error ? err.message : String(err) }));
};
