/// <reference lib="webworker" />
/**
 * Speech-to-text off the UI thread (section 9): loads a Whisper model with
 * transformers.js on WebGPU or the CPU, then listens to each window in turn,
 * posting its words as soon as they are known so the dialog can show
 * progress. Cancel is terminate(): nothing here outlives the worker.
 */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import type { AsrMessage, AsrRequest, AsrWord } from "./asr-protocol";
import { asrModel, RUNTIME } from "./models";
import { opfsCache, writeManifest } from "./opfs-cache";

declare const self: DedicatedWorkerGlobalScope;

env.allowLocalModels = false;
env.useBrowserCache = false;
env.useCustomCache = true;
env.customCache = opfsCache;

const post = (m: AsrMessage) => self.postMessage(m);

let loaded: { key: string; asr: AutomaticSpeechRecognitionPipeline } | null = null;

async function load(req: AsrRequest): Promise<AutomaticSpeechRecognitionPipeline> {
  const key = `${req.model}/${req.device}`;
  if (loaded?.key === key) return loaded.asr;
  const m = asrModel(req.model);
  const files = m.files[req.device];
  if (!files) throw new Error(`${m.label} needs a graphics card with WebGPU`);
  const progress = new Map<string, { loaded: number; total: number }>();
  const asr = (await pipeline("automatic-speech-recognition", m.repo, {
    device: req.device,
    dtype: files.dtype as never,
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== "progress" || !p.file) return;
      progress.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
      let l = 0;
      let t = 0;
      for (const v of progress.values()) {
        l += v.loaded;
        t += v.total;
      }
      post({ type: "loading", loaded: l, total: Math.max(t, files.bytes) });
    },
  })) as AutomaticSpeechRecognitionPipeline;
  loaded = { key, asr };
  // Storage lists the folders by these manifests; a failure here must not stop the captions.
  await writeManifest(m.dir, `Speech to text: ${m.label} (${m.repo.split("/")[1]})`, m.licence).catch(() => 0);
  if (req.device === "wasm") await writeManifest(RUNTIME.dir, RUNTIME.name, RUNTIME.licence).catch(() => 0);
  return asr;
}

/** Whisper's word chunks: " Hello," with [start, end] seconds (end may be null on the last word). */
type Chunk = { text: string; timestamp: [number, number | null] };

async function run(req: AsrRequest): Promise<void> {
  const asr = await load(req);
  post({ type: "ready", device: req.device });
  const rate = 16000;
  for (let i = 0; i < req.windows.length; i++) {
    const [a, b] = req.windows[i]!;
    const out = (await asr(req.audio.subarray(a, b), {
      return_timestamps: "word",
      ...(req.language ? { language: req.language } : {}),
      ...(asrModel(req.model).translates ? { task: req.task } : {}),
    } as never)) as { text: string; chunks?: Chunk[] };
    const off = a / rate;
    const len = (b - a) / rate;
    const words: AsrWord[] = [];
    for (const c of out.chunks ?? []) {
      const text = c.text.trim();
      if (!text) continue;
      const s = Math.max(0, Math.min(len, c.timestamp[0]));
      const e = Math.max(s, Math.min(len, c.timestamp[1] ?? s + 0.3));
      words.push({ text, start: off + s, end: off + e });
    }
    post({ type: "words", done: i + 1, total: req.windows.length, words });
  }
  post({ type: "done" });
}

self.onmessage = (e: MessageEvent<AsrRequest>) => {
  if (e.data?.type !== "run") return;
  run(e.data).catch((err: unknown) => post({ type: "error", message: err instanceof Error ? err.message : String(err) }));
};
