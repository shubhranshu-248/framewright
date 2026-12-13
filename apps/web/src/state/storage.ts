import { listCachedModels, type ModelCacheEntry } from "@framewright/ai";

/**
 * What Framewright keeps in the browser's private storage (OPFS), by kind,
 * so people can see where the space goes and free what can be rebuilt.
 * Projects, autosaves and kept recordings are listed but never cleared here.
 */

export type CacheKind = "mattes" | "faces" | "thumbs" | "proxies";

export interface StorageReport {
  /** Bytes the browser says this site uses, and may use. */
  usage: number;
  quota: number;
  models: ModelCacheEntry[];
  caches: Record<CacheKind, number>;
}

const PATHS: Record<CacheKind, string[]> = {
  mattes: ["mattes"],
  faces: ["faces"],
  thumbs: ["cache", "thumbs"],
  proxies: ["cache", "proxies"],
};

async function root(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await navigator.storage.getDirectory();
  } catch {
    return null;
  }
}

async function dirAt(parts: readonly string[]): Promise<FileSystemDirectoryHandle | null> {
  let d = await root();
  for (const p of parts) {
    if (!d) return null;
    try {
      d = await d.getDirectoryHandle(p);
    } catch {
      return null;
    }
  }
  return d;
}

/** Total bytes of the files under a folder. */
export async function folderBytes(dir: FileSystemDirectoryHandle): Promise<number> {
  let n = 0;
  for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
    if (h.kind === "file") n += (await (h as FileSystemFileHandle).getFile()).size;
    else n += await folderBytes(h as FileSystemDirectoryHandle);
  }
  return n;
}

export async function storageReport(): Promise<StorageReport> {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const caches = { mattes: 0, faces: 0, thumbs: 0, proxies: 0 } as Record<CacheKind, number>;
  for (const k of Object.keys(PATHS) as CacheKind[]) {
    const d = await dirAt(PATHS[k]);
    caches[k] = d ? await folderBytes(d).catch(() => 0) : 0;
  }
  return { usage: est?.usage ?? 0, quota: est?.quota ?? 0, models: await listCachedModels().catch(() => []), caches };
}

/** Delete one kind of rebuildable cache and forget what was read from it. */
export async function clearCache(kind: CacheKind): Promise<void> {
  const parts = PATHS[kind];
  const parent = await dirAt(parts.slice(0, -1));
  await parent?.removeEntry(parts[parts.length - 1]!, { recursive: true }).catch(() => undefined);
  if (kind === "mattes") {
    (await import("../player/mattes")).forgetAllMattes();
    const { useMattes } = await import("./mattes");
    useMattes.setState({ ready: {} });
  } else if (kind === "faces") {
    (await import("../player/faces")).forgetAllFaces();
    const { useFaces } = await import("./faces");
    useFaces.setState({ ready: {} });
  } else if (kind === "proxies") {
    // The viewer reads the original files until proxies are built again.
    const { useMediaCache } = await import("./media-cache");
    useMediaCache.setState({ proxies: {} });
  }
  // Thumbnails on screen stay (they are in memory); they are rebuilt from the files next time.
  void import("../player/playback-store").then((p) => p.player()?.refresh());
}
