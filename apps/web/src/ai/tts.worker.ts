/// <reference lib="webworker" />
/**
 * AI voice-over (ADR-020) off the UI thread: misaki-js turns English text
 * into Kokoro's phonemes (no eSpeak, no GPL), then Kokoro 82M (8-bit, on the
 * processor) speaks them one sentence at a time.
 */
import * as ort from "onnxruntime-web";
import { createEnglishG2P } from "misaki-js";
import { TTS_MODEL } from "./models";
import { modelBytes, ortEngineUrls } from "./ort-runtime";
import { writeManifest } from "./opfs-cache";
import { piecesOf, sentencesOf, tokensOf } from "./tts-text";
import type { TtsMessage, TtsRequest } from "./tts-protocol";

declare const self: DedicatedWorkerGlobalScope;

const post = (m: TtsMessage, transfer: Transferable[] = []) => self.postMessage(m, transfer);
const STYLE = 256;
/** Pause after each sentence, seconds. */
const GAP = 0.12;

let session: Promise<ort.InferenceSession> | null = null;
let vocab: Promise<Record<string, number>> | null = null;
const voices = new Map<string, Promise<Float32Array>>();

const progress = (what: string) => (loaded: number, total: number) => post({ type: "loading", what, loaded, total });

function model(): Promise<ort.InferenceSession> {
  session ??= (async () => {
    ort.env.wasm.wasmPaths = await ortEngineUrls(ort.env.versions.web!);
    const bytes = await modelBytes(TTS_MODEL.base + TTS_MODEL.file, progress("voice model"));
    const s = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
    await writeManifest(TTS_MODEL.dir, `Voice-over: ${TTS_MODEL.name}`, TTS_MODEL.licence).catch(() => 0);
    return s;
  })();
  session.catch(() => (session = null));
  return session;
}

function vocabulary(): Promise<Record<string, number>> {
  vocab ??= modelBytes(TTS_MODEL.base + "tokenizer.json").then((b) => (JSON.parse(new TextDecoder().decode(b)) as { model: { vocab: Record<string, number> } }).model.vocab);
  vocab.catch(() => (vocab = null));
  return vocab;
}

function voice(id: string): Promise<Float32Array> {
  let v = voices.get(id);
  if (!v) {
    v = modelBytes(`${TTS_MODEL.base}voices/${id}.bin`).then((b) => new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4));
    v.catch(() => voices.delete(id));
    voices.set(id, v);
  }
  return v;
}

const g2p = createEnglishG2P({
  json: async (name) => JSON.parse(new TextDecoder().decode(await modelBytes(TTS_MODEL.g2p.base + name, progress("pronunciation data")))),
  binary: async (name) => {
    const b = await modelBytes(TTS_MODEL.g2p.base + name);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  },
});

async function speak(s: ort.InferenceSession, ids: number[], style: Float32Array, speed: number): Promise<Float32Array> {
  const row = Math.min(ids.length, style.length / STYLE - 1);
  const input = new ort.Tensor("int64", BigInt64Array.from([0, ...ids, 0].map(BigInt)), [1, ids.length + 2]);
  const ref = new ort.Tensor("float32", style.slice(row * STYLE, (row + 1) * STYLE), [1, STYLE]);
  const sp = new ort.Tensor("float32", new Float32Array([speed]), [1]);
  const res = await s.run({ input_ids: input, style: ref, speed: sp });
  const out = res[s.outputNames[0]!]!;
  const audio = ((await out.getData()) as Float32Array).slice();
  for (const t of [input, ref, sp, out]) t.dispose();
  return audio;
}

async function run(req: TtsRequest): Promise<void> {
  const sentences = sentencesOf(req.text);
  if (!sentences.length) throw new Error("there is no text to speak");
  const accent = req.voice.startsWith("b") ? "gb" : "us";
  const [phonemize, s, v, style] = await Promise.all([g2p(accent), model(), vocabulary(), voice(req.voice)]);
  await writeManifest(TTS_MODEL.g2p.name, "Voice-over: English pronunciation (misaki-js)", TTS_MODEL.g2p.licence).catch(() => 0);
  const speed = Math.min(2, Math.max(0.5, req.speed));
  const parts: Float32Array[] = [];
  const gap = new Float32Array(Math.round(GAP * TTS_MODEL.rate));
  for (const [i, sentence] of sentences.entries()) {
    for (const piece of piecesOf(phonemize(sentence), v, TTS_MODEL.maxTokens)) {
      const ids = tokensOf(piece, v);
      if (ids.length) parts.push(await speak(s, ids, style, speed));
    }
    parts.push(gap);
    post({ type: "progress", done: i + 1, total: sentences.length });
  }
  const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    audio.set(p, at);
    at += p.length;
  }
  post({ type: "done", audio, rate: TTS_MODEL.rate }, [audio.buffer]);
}

self.onmessage = (e: MessageEvent<TtsRequest>) => {
  if (e.data?.type !== "run") return;
  run(e.data).catch((err: unknown) => post({ type: "error", message: err instanceof Error ? err.message : String(err) }));
};
