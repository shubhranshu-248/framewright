import { opfsCache } from "./opfs-cache";

/**
 * Point ONNX Runtime at its engine files: fetched from jsDelivr (the npm
 * package, same version) once and kept in OPFS models/onnx-runtime/, like
 * transformers.js does for the speech and matting models (ADR-011).
 */
export async function ortEngineUrls(version: string): Promise<{ mjs: string; wasm: string }> {
  const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${version}/dist/`;
  const get = async (name: string, type: string) => {
    const url = base + name;
    let r = await opfsCache.match(url);
    if (!r) {
      const f = await fetch(url, { mode: "cors", credentials: "omit" });
      if (!f.ok) throw new Error(`Failed to fetch ${name}: HTTP ${f.status}`);
      await opfsCache.put(url, f.clone());
      r = f;
    }
    return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type }));
  };
  const [mjs, wasm] = await Promise.all([get("ort-wasm-simd-threaded.asyncify.mjs", "text/javascript"), get("ort-wasm-simd-threaded.asyncify.wasm", "application/wasm")]);
  return { mjs, wasm };
}

/** A model file from the Hugging Face hub through the OPFS cache, with download progress. */
export async function modelBytes(url: string, onProgress?: (loaded: number, total: number) => void): Promise<Uint8Array> {
  const hit = await opfsCache.match(url);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const r = await fetch(url, { mode: "cors", credentials: "omit" });
  if (!r.ok || !r.body) throw new Error(`Failed to fetch the model: HTTP ${r.status}`);
  // A compressed response's length counts compressed bytes, while the
  // stream hands out the decompressed ones: only trust it when uncompressed.
  const total = r.headers.get("content-encoding") ? 0 : Number(r.headers.get("content-length")) || 0;
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.byteLength;
    onProgress?.(loaded, Math.max(total, loaded));
  }
  const bytes = new Uint8Array(loaded);
  let o = 0;
  for (const p of parts) {
    bytes.set(p, o);
    o += p.byteLength;
  }
  await opfsCache.put(url, new Response(bytes));
  return bytes;
}
