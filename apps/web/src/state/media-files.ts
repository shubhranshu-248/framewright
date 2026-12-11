import { create } from "zustand";
import { cacheKey, useMediaCache } from "./media-cache";
import { isImageFile, stillVideo } from "./stills";

/** Fingerprints whose original file is open this session, for the UI. */
export const useLinkedFiles = create<{ linked: ReadonlySet<string> }>(() => ({ linked: new Set() }));

/**
 * The original files picked this session, by fingerprint. Files picked with
 * <input type=file> cannot be reopened after a reload, so after a restart
 * clips play from their proxy if one exists, otherwise they show as offline
 * until relinked (relink comes with the desktop file handles, D-track).
 */
const files = new Map<string, File>();

export function registerFile(fingerprint: string, file: File): void {
  files.set(fingerprint, file);
  useLinkedFiles.setState((s) => ({ linked: new Set(s.linked).add(fingerprint) }));
}

export function originalFile(fingerprint: string): File | null {
  return files.get(fingerprint) ?? null;
}

async function proxyFile(fingerprint: string): Promise<File | null> {
  if (useMediaCache.getState().proxies[fingerprint]?.state === "building") return null;
  try {
    let dir = await navigator.storage.getDirectory();
    for (const part of ["cache", "proxies"]) dir = await dir.getDirectoryHandle(part);
    const f = await (await dir.getFileHandle(`${cacheKey(fingerprint)}.mp4`)).getFile();
    return f.size > 0 ? f : null;
  } catch {
    return null;
  }
}

/** A picture, as the short video the decoder reads. */
async function stillSource(fingerprint: string): Promise<{ blob: Blob; proxy: boolean } | null> {
  const original = originalFile(fingerprint);
  return original && isImageFile(original) ? { blob: await stillVideo(original), proxy: false } : null;
}

/** What the viewer should decode: the proxy when there is one (fast), else the original. */
export async function playbackSource(fingerprint: string): Promise<{ blob: Blob; proxy: boolean } | null> {
  const still = await stillSource(fingerprint);
  if (still) return still;
  const proxy = await proxyFile(fingerprint);
  if (proxy) return { blob: proxy, proxy: true };
  const original = originalFile(fingerprint);
  return original ? { blob: original, proxy: false } : null;
}

/** What export should decode: the original (full quality), else the proxy. */
export async function exportSource(fingerprint: string): Promise<{ blob: Blob; proxy: boolean } | null> {
  const still = await stillSource(fingerprint);
  if (still) return still;
  const original = originalFile(fingerprint);
  if (original) return { blob: original, proxy: false };
  const proxy = await proxyFile(fingerprint);
  return proxy ? { blob: proxy, proxy: true } : null;
}
