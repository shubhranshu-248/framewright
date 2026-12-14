/**
 * A model file cache in OPFS that transformers.js uses in place of the
 * browser's Cache API (env.customCache). Files land in models/<dir>/<path>,
 * the layout Storage lists and deletes, so one Delete frees a whole model.
 */

/** Where a downloaded URL lives in OPFS: models/<dir>/<parts...>; null for anything else. */
export function cachePath(url: string): { dir: string; parts: string[] } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const seg = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const safe = (s: string) => s.length > 0 && s !== "." && s !== ".." && !/[\\:*?"<>|]/.test(s);
  // https://huggingface.co/<owner>/<repo>/resolve/<revision>/<file...>
  const r = seg.indexOf("resolve");
  if (r === 2 && seg.length > 4) {
    const parts = seg.slice(4);
    return parts.every(safe) && safe(seg[1]!) ? { dir: seg[1]!, parts } : null;
  }
  const file = seg[seg.length - 1] ?? "";
  // The pronunciation data for text-to-speech: cdn.jsdelivr.net/npm/misaki-js@<v>/data/<file>.
  if (u.hostname === "cdn.jsdelivr.net" && seg[0] === "npm" && /^misaki-js@[\w.-]+$/.test(seg[1] ?? "") && seg[2] === "data" && seg.length === 4 && safe(file)) return { dir: "misaki-js", parts: [file] };
  // The ONNX Runtime engine (.wasm and its .mjs loader).
  if (/^ort-wasm.*\.(wasm|mjs)$/.test(file)) return { dir: "onnx-runtime", parts: [file] };
  return null;
}

async function modelsRoot(create: boolean): Promise<FileSystemDirectoryHandle | null> {
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle("models", { create });
  } catch {
    return null;
  }
}

async function walk(dir: FileSystemDirectoryHandle, parts: string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
  let d = dir;
  for (const p of parts) {
    try {
      d = await d.getDirectoryHandle(p, { create });
    } catch {
      return null;
    }
  }
  return d;
}

function typeOf(name: string): string {
  if (name.endsWith(".json")) return "application/json";
  if (name.endsWith(".wasm")) return "application/wasm";
  if (name.endsWith(".mjs")) return "text/javascript";
  return "application/octet-stream";
}

export const opfsCache = {
  async match(request: string): Promise<Response | undefined> {
    const at = cachePath(request);
    const root = at && (await modelsRoot(false));
    if (!at || !root) return undefined;
    const dir = await walk(root, [at.dir, ...at.parts.slice(0, -1)], false);
    if (!dir) return undefined;
    try {
      const file = await (await dir.getFileHandle(at.parts[at.parts.length - 1]!)).getFile();
      return new Response(file, { headers: { "content-length": String(file.size), "content-type": typeOf(file.name) } });
    } catch {
      return undefined;
    }
  },

  async put(request: string, response: Response): Promise<void> {
    const at = cachePath(request);
    const root = at && (await modelsRoot(true));
    if (!at || !root) return;
    const dir = await walk(root, [at.dir, ...at.parts.slice(0, -1)], true);
    if (!dir) return;
    const handle = await dir.getFileHandle(at.parts[at.parts.length - 1]!, { create: true });
    // The writable is a swap file until close, so a failed download leaves nothing half-written.
    const w = await handle.createWritable();
    try {
      await w.write(await response.arrayBuffer());
      await w.close();
    } catch (e) {
      await w.abort().catch(() => {});
      throw e;
    }
  },

  async delete(request: string): Promise<boolean> {
    const at = cachePath(request);
    const root = at && (await modelsRoot(false));
    if (!at || !root) return false;
    const dir = await walk(root, [at.dir, ...at.parts.slice(0, -1)], false);
    try {
      await dir?.removeEntry(at.parts[at.parts.length - 1]!);
      return !!dir;
    } catch {
      return false;
    }
  },
};

async function sizeOf(dir: FileSystemDirectoryHandle): Promise<number> {
  let n = 0;
  for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
    if (h.kind === "file") n += (await (h as FileSystemFileHandle).getFile()).size;
    else n += await sizeOf(h as FileSystemDirectoryHandle);
  }
  return n;
}

/** Record what a model folder holds so Storage can name it, size it and say its licence. */
export async function writeManifest(dir: string, name: string, licence: string): Promise<number> {
  const root = await modelsRoot(true);
  const d = root && (await walk(root, [dir], true));
  if (!d) return 0;
  let old: { downloadedAt?: string } = {};
  try {
    old = JSON.parse(await (await (await d.getFileHandle("manifest.json")).getFile()).text()) as typeof old;
  } catch {
    /* first time */
  }
  const bytes = await sizeOf(d);
  const w = await (await d.getFileHandle("manifest.json", { create: true })).createWritable();
  await w.write(JSON.stringify({ name, licence, bytes, downloadedAt: old.downloadedAt ?? new Date().toISOString() }));
  await w.close();
  return bytes;
}
