/// <reference lib="webworker" />
/**
 * Caption translation off the UI thread (section 9): loads OPUS-MT pairs
 * with transformers.js on the processor (8-bit, small and quick for short
 * lines) and translates the captions a few at a time, reporting progress.
 * Cancel is terminate(): nothing here outlives the worker.
 */
import { env, pipeline, type TranslationPipeline } from "@huggingface/transformers";
import { RUNTIME } from "./models";
import { opfsCache, writeManifest } from "./opfs-cache";
import type { MtMessage, MtRequest } from "./translate-protocol";
import { MT_LICENCE, MT_PAIR_BYTES, mtLanguageName, type MtStep } from "./translate-models";

declare const self: DedicatedWorkerGlobalScope;

env.allowLocalModels = false;
env.useBrowserCache = false;
env.useCustomCache = true;
env.customCache = opfsCache;

const post = (m: MtMessage) => self.postMessage(m);

/** Loaded pairs stay while the worker lives, so a second language reuses the first leg. */
const loaded = new Map<string, TranslationPipeline>();

async function load(s: MtStep, index: number): Promise<TranslationPipeline> {
  const have = loaded.get(s.repo);
  if (have) return have;
  const progress = new Map<string, { loaded: number; total: number }>();
  const mt = (await pipeline("translation", s.repo, {
    device: "wasm",
    dtype: "q8",
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== "progress" || !p.file) return;
      progress.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
      let l = 0;
      let t = 0;
      for (const v of progress.values()) {
        l += v.loaded;
        t += v.total;
      }
      post({ type: "loading", step: index, loaded: l, total: Math.max(t, MT_PAIR_BYTES) });
    },
  })) as TranslationPipeline;
  loaded.set(s.repo, mt);
  await writeManifest(s.dir, `Translation: ${mtLanguageName(s.from)} to ${mtLanguageName(s.to)} (${s.dir})`, MT_LICENCE).catch(() => 0);
  await writeManifest(RUNTIME.dir, RUNTIME.name, RUNTIME.licence).catch(() => 0);
  return mt;
}

const BATCH = 8;

async function run(req: MtRequest): Promise<void> {
  const models: TranslationPipeline[] = [];
  for (let i = 0; i < req.route.length; i++) models.push(await load(req.route[i]!, i));
  let texts = req.texts;
  const total = texts.length * models.length;
  let done = 0;
  post({ type: "progress", done, total });
  for (const mt of models) {
    const out: string[] = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      const batch = texts.slice(i, i + BATCH);
      const got = (await mt(batch, { max_new_tokens: 256 } as never)) as { translation_text: string }[];
      batch.forEach((t, k) => out.push(t.trim() ? (got[k]?.translation_text ?? "").trim() : ""));
      done += batch.length;
      post({ type: "progress", done, total });
    }
    texts = out;
  }
  post({ type: "done", texts });
}

self.onmessage = (e: MessageEvent<MtRequest>) => {
  if (e.data?.type !== "run") return;
  run(e.data).catch((err: unknown) => post({ type: "error", message: err instanceof Error ? err.message : String(err) }));
};
