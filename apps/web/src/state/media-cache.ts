import { create } from "zustand";
import { isImageFile, stillThumbnail } from "./stills";
import type { ProbeResult, Tier } from "@framewright/media-web/src/import";

/**
 * Per-file derived data that is cheap to rebuild and so is kept out of the
 * project file: thumbnails and proxies, keyed by media fingerprint and
 * cached on OPFS (CLAUDE.md: caches are disposable).
 */
export type ProxyState =
  | { state: "none" }
  | { state: "queued" }
  | { state: "building"; progress: number }
  | { state: "ready" }
  | { state: "failed"; reason: string };

interface MediaCacheState {
  thumbs: Record<string, string>;
  proxies: Record<string, ProxyState>;
}

export const useMediaCache = create<MediaCacheState>(() => ({ thumbs: {}, proxies: {} }));

const setProxy = (fp: string, p: ProxyState) =>
  useMediaCache.setState((s) => ({ proxies: { ...s.proxies, [fp]: p } }));

/** File-name-safe key for a fingerprint like "v1:abcd...". */
export const cacheKey = (fp: string) => fp.replace(/[^a-zA-Z0-9]/g, "-");

async function cacheDir(kind: "thumbs" | "proxies"): Promise<FileSystemDirectoryHandle | null> {
  if (typeof navigator === "undefined" || !("storage" in navigator) || !("getDirectory" in navigator.storage)) return null;
  let dir = await navigator.storage.getDirectory();
  for (const part of ["cache", kind]) dir = await dir.getDirectoryHandle(part, { create: true });
  return dir;
}

async function cachedFile(kind: "thumbs" | "proxies", name: string): Promise<File | null> {
  try {
    const dir = await cacheDir(kind);
    return dir ? await (await dir.getFileHandle(name)).getFile() : null;
  } catch {
    return null;
  }
}

let tier: Tier = "mid";

/** Set once at start-up from perf/tier.ts; "mid" until then. */
export function setDeviceTier(t: Tier): void {
  tier = t;
}

export function deviceTier(): Tier {
  return tier;
}

/** Poster thumbnail: from cache if present, otherwise decoded once and cached. */
export async function ensureThumbnail(fp: string, file: File): Promise<void> {
  if (useMediaCache.getState().thumbs[fp]) return;
  const name = `${cacheKey(fp)}.jpg`;
  let image: Blob | null = await cachedFile("thumbs", name);
  if (!image) {
    if (isImageFile(file)) image = await stillThumbnail(file, 90);
    else {
      const { makeThumbnails } = await import("@framewright/media-web/src/import");
      image = (await makeThumbnails(file, { count: 1, height: 90 }))[0]?.image ?? null;
    }
    if (!image) return;
    const dir = await cacheDir("thumbs");
    if (dir) {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(image);
      await w.close();
    }
  }
  const url = URL.createObjectURL(image);
  useMediaCache.setState((s) => ({ thumbs: { ...s.thumbs, [fp]: url } }));
}

let queue: Promise<void> = Promise.resolve();

/**
 * Build a proxy in the background when the policy asks for one. Proxies run
 * one at a time so editing stays smooth while they build.
 */
export function ensureProxy(fp: string, file: File, probe: ProbeResult, tier = deviceTier()): void {
  const current = useMediaCache.getState().proxies[fp];
  if (current && current.state !== "failed" && current.state !== "none") return;
  queue = queue.then(() => buildProxy(fp, file, probe, tier));
  void queue;
}

async function buildProxy(fp: string, file: File, probe: ProbeResult, tier: Tier): Promise<void> {
  const { decideProxy, makeProxy } = await import("@framewright/media-web/src/import");
  const decision = decideProxy(probe, tier);
  if (!decision.proxy) {
    setProxy(fp, { state: "none" });
    return;
  }
  const name = `${cacheKey(fp)}.mp4`;
  const existing = await cachedFile("proxies", name);
  if (existing && existing.size > 0) {
    setProxy(fp, { state: "ready" });
    return;
  }
  setProxy(fp, { state: "building", progress: 0 });
  try {
    const dir = await cacheDir("proxies");
    const tmp = `${name}.part`;
    let blob: Blob | null = null;
    if (dir) {
      const writable = await (await dir.getFileHandle(tmp, { create: true })).createWritable();
      await makeProxy(file, decision, {
        fps: probe.video?.fps ?? 30,
        writable,
        onProgress: (p) => setProxy(fp, { state: "building", progress: p }),
      });
      // makeProxy finalises the output, which closes the stream.
      const handle = await dir.getFileHandle(tmp);
      await (handle as unknown as { move(name: string): Promise<void> }).move(name);
    } else {
      blob = await makeProxy(file, decision, {
        fps: probe.video?.fps ?? 30,
        onProgress: (p) => setProxy(fp, { state: "building", progress: p }),
      });
    }
    void blob;
    setProxy(fp, { state: "ready" });
  } catch (e) {
    setProxy(fp, { state: "failed", reason: e instanceof Error ? e.message : String(e) });
  }
}
