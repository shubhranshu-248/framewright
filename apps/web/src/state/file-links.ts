import { create } from "zustand";
import { registerFile } from "./media-files";
import { useProject } from "./project";

/**
 * Keeping media linked across restarts (P3-06). Where the browser has the
 * File System Access API (Chrome, Edge, the desktop app), import keeps a
 * handle to each file in IndexedDB, keyed by fingerprint. On the next start
 * the files reopen by themselves when permission is still granted, or with
 * one "Reconnect" click when the browser asks again. A moved or renamed file
 * can be relinked by hand; its fingerprint must match, so the wrong file is
 * never swapped in.
 */
type Handle = FileSystemFileHandle & {
  queryPermission?(o: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(o: { mode: "read" }): Promise<PermissionState>;
};

interface Links {
  /** Files with a stored handle that need a click to reopen. */
  waiting: string[];
  set: (waiting: string[]) => void;
}

export const useFileLinks = create<Links>((set) => ({ waiting: [], set: (waiting) => set({ waiting }) }));

const DB = "framewright-links";
const STORE = "handles";

function db(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const d = await db();
  if (!d) return null;
  return new Promise((resolve) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export async function saveHandle(fingerprint: string, handle: FileSystemFileHandle): Promise<void> {
  await tx("readwrite", (s) => s.put(handle, fingerprint));
}

async function loadHandle(fingerprint: string): Promise<Handle | null> {
  return (await tx<Handle>("readonly", (s) => s.get(fingerprint) as IDBRequest<Handle>)) ?? null;
}

async function open(fp: string, h: Handle): Promise<boolean> {
  try {
    registerFile(fp, await h.getFile());
    return true;
  } catch {
    return false; // moved or deleted: relink by hand
  }
}

/** On start: reopen every file we still may read; list the rest. */
export async function restoreLinks(fingerprints: readonly string[]): Promise<void> {
  const waiting: string[] = [];
  for (const fp of fingerprints) {
    const h = await loadHandle(fp);
    if (!h) continue;
    const state = (await h.queryPermission?.({ mode: "read" })) ?? "granted";
    if (state === "granted") await open(fp, h);
    else waiting.push(fp);
  }
  useFileLinks.getState().set(waiting);
}

/** Must run from a click: the browser shows one prompt per file. */
export async function reconnectFiles(): Promise<number> {
  const waiting = useFileLinks.getState().waiting;
  let n = 0;
  const left: string[] = [];
  for (const fp of waiting) {
    const h = await loadHandle(fp);
    const state = h ? ((await h.requestPermission?.({ mode: "read" })) ?? "granted") : "denied";
    if (h && state === "granted" && (await open(fp, h))) n++;
    else left.push(fp);
  }
  useFileLinks.getState().set(left);
  useProject.setState({ notice: left.length === 0 ? `Reconnected ${n} file${n === 1 ? "" : "s"}` : `Reconnected ${n}; ${left.length} still offline` });
  return n;
}

/** Point a media item at a file the user picked again; refuses a different file. */
export async function relink(expected: string, file: File, handle?: FileSystemFileHandle): Promise<boolean> {
  const { fingerprintMedia } = await import("@framewright/media-web/src/import");
  const fp = await fingerprintMedia(file);
  if (fp !== expected) {
    useProject.setState({ notice: `${file.name} is a different file from the one in the project` });
    return false;
  }
  registerFile(fp, file);
  if (handle) await saveHandle(fp, handle);
  useFileLinks.getState().set(useFileLinks.getState().waiting.filter((w) => w !== fp));
  useProject.setState({ notice: `Relinked ${file.name}` });
  return true;
}

/**
 * File types the Import window shows. Extensions are listed for every kind:
 * with bare "video/*" and friends, Windows file windows can filter out
 * common files (such as .mkv or .m4a) or show nothing at all.
 */
export const PICKER_ACCEPT: Record<string, string[]> = {
  "video/*": [".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi", ".mts", ".m2ts", ".3gp"],
  "audio/*": [".mp3", ".m4a", ".aac", ".wav", ".ogg", ".oga", ".opus", ".flac", ".weba"],
  "image/*": [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif", ".svg"],
  "text/plain": [".srt", ".vtt", ".edl"],
  "application/json": [".otio"],
  "application/xml": [".xml"],
};

type OpenPicker = (o: { multiple: boolean; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle[]>;

let pickerFailed = false;

/**
 * Whether the handle file window can be tried. Once it has failed, Import
 * goes straight to <input type=file> so the click itself opens a window
 * (a failed picker can use up the click, so a fallback after it may not open).
 */
export function canUsePicker(): boolean {
  return !pickerFailed && typeof (window as unknown as { showOpenFilePicker?: OpenPicker }).showOpenFilePicker === "function";
}

/** For tests. */
export function resetPicker(): void {
  pickerFailed = false;
}

/**
 * Pick files with handles where the browser allows it. null means the
 * picker is missing or failed: use <input type=file> instead.
 */
export async function pickFiles(multiple = true): Promise<{ file: File; handle: FileSystemFileHandle }[] | null> {
  if (!canUsePicker()) return null;
  const picker = (window as unknown as { showOpenFilePicker: OpenPicker }).showOpenFilePicker;
  try {
    const handles = await picker({
      multiple,
      types: [
        {
          description: "Media, subtitles and timelines",
          accept: PICKER_ACCEPT,
        },
      ],
    });
    return Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })));
  } catch (e) {
    if ((e as Error).name === "AbortError") return [];
    console.warn("File window failed, using the plain one from now on", e);
    pickerFailed = true;
    return null;
  }
}

/** Handles for dropped files, where the browser gives them (Chrome). */
export async function droppedHandles(items: DataTransferItemList): Promise<(FileSystemFileHandle | null)[]> {
  const out: Promise<FileSystemFileHandle | null>[] = [];
  for (const item of items) {
    const get = (item as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }).getAsFileSystemHandle;
    out.push(
      item.kind === "file" && get
        ? get.call(item).then((h) => (h && h.kind === "file" ? (h as FileSystemFileHandle) : null)).catch(() => null)
        : Promise.resolve(null),
    );
  }
  return Promise.all(out);
}
