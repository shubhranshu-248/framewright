import { create } from "zustand";
import { MemoryDir, OpfsDir, type Dir } from "@framewright/storage";
import { projectId, replaceOpenProject, saveNow, useProject } from "./project";

/**
 * Named versions of the open project ("Before client notes", "v2 cut").
 * Autosave keeps only the last few seconds of saves; a version is a whole
 * copy kept until it is deleted, so an edit can be undone days later.
 * Versions live beside the project's autosaves, in their own folder, and
 * go when the project is deleted.
 */

export interface VersionEntry {
  id: string;
  name: string;
  /** Epoch ms. */
  savedAt: number;
  /** Bytes on disk. */
  size: number;
  /** Kept by the app (before a restore), not by the user. */
  auto?: boolean;
}

/** The oldest versions go once a project has more than this. */
export const MAX_VERSIONS = 30;
const INDEX = "index.json";

let openDir: (id: string) => Promise<Dir> = async (id) =>
  typeof navigator !== "undefined" && "storage" in navigator && "getDirectory" in navigator.storage ? OpfsDir.open(["versions", id]) : new MemoryDir();

/** Tests: where versions live. */
export function setVersionStorage(open: (id: string) => Promise<Dir>): void {
  openDir = open;
}

export const useVersions = create<{ list: VersionEntry[] }>(() => ({ list: [] }));

function parseIndex(bytes: Uint8Array | null): VersionEntry[] {
  if (!bytes) return [];
  try {
    const v = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((e): e is VersionEntry => !!e && typeof e.id === "string" && typeof e.name === "string" && typeof e.savedAt === "number");
  } catch {
    return [];
  }
}

async function readIndex(dir: Dir): Promise<VersionEntry[]> {
  return parseIndex(await dir.read(INDEX)).sort((a, b) => b.savedAt - a.savedAt);
}

async function writeIndex(dir: Dir, list: VersionEntry[]): Promise<void> {
  await dir.write(INDEX, new TextEncoder().encode(JSON.stringify(list)));
}

/** "Version N", one past the highest such name in use. */
export function nextVersionName(list: readonly { name: string; auto?: boolean }[]): string {
  let n = 0;
  for (const v of list) {
    const m = /^version (\d+)$/i.exec(v.name.trim());
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `Version ${Math.max(n, list.filter((v) => !v.auto).length) + 1}`;
}

/** Newest first; past `max`, the oldest are dropped (the returned `gone`). */
export function keepNewest(list: readonly VersionEntry[], max = MAX_VERSIONS): { kept: VersionEntry[]; gone: VersionEntry[] } {
  const sorted = [...list].sort((a, b) => b.savedAt - a.savedAt);
  return { kept: sorted.slice(0, max), gone: sorted.slice(max) };
}

/** Read the open project's versions into `useVersions`. */
export async function refreshVersions(): Promise<VersionEntry[]> {
  const list = await readIndex(await openDir(projectId()));
  useVersions.setState({ list });
  return list;
}

let lastAt = 0;
function newId(now: number): { id: string; at: number } {
  // Two saves in one millisecond still get distinct, ordered times.
  const at = Math.max(now, lastAt + 1);
  lastAt = at;
  const rnd = globalThis.crypto?.randomUUID?.().slice(0, 6) ?? Math.random().toString(36).slice(2, 8);
  return { id: `v-${at.toString(36)}-${rnd}`, at };
}

/** Keep the open project as it is now under `name` (blank: "Version N"). */
export async function saveVersion(name = "", opts: { auto?: boolean; quiet?: boolean } = {}): Promise<VersionEntry | null> {
  const session = useProject.getState().session;
  if (!session) return null;
  const bytes = session.toBytes();
  const dir = await openDir(projectId());
  const list = await readIndex(dir);
  const { id, at } = newId(Date.now());
  const entry: VersionEntry = { id, name: name.trim().slice(0, 80) || nextVersionName(list), savedAt: at, size: bytes.length, ...(opts.auto ? { auto: true } : {}) };
  await dir.write(`${id}.fwbin`, bytes);
  const { kept, gone } = keepNewest([entry, ...list]);
  await writeIndex(dir, kept);
  for (const g of gone) await dir.remove(`${g.id}.fwbin`).catch(() => {});
  useVersions.setState({ list: kept });
  if (!opts.quiet) useProject.setState({ notice: `Saved "${entry.name}". Projects lists it under Versions to go back to it.` });
  return entry;
}

/**
 * Go back to a version. The project as it is now is kept first as a
 * version of its own, so a restore can itself be undone.
 */
export async function restoreVersion(id: string): Promise<boolean> {
  if (!useProject.getState().session) {
    useProject.setState({ notice: "Open the project first, then go back to a version" });
    return false;
  }
  const dir = await openDir(projectId());
  const list = await readIndex(dir);
  const v = list.find((x) => x.id === id);
  const bytes = v ? await dir.read(`${id}.fwbin`) : null;
  if (!v || !bytes) {
    useProject.setState({ notice: "That version is gone" });
    return false;
  }
  await saveNow();
  await saveVersion(`Before going back to "${v.name}"`, { auto: true, quiet: true });
  try {
    replaceOpenProject(bytes, `Went back to "${v.name}". The project as it was is kept as a version too.`);
  } catch (e) {
    useProject.setState({ notice: `That version could not be opened: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
  return true;
}

export async function deleteVersion(id: string): Promise<void> {
  const dir = await openDir(projectId());
  const list = (await readIndex(dir)).filter((v) => v.id !== id);
  await dir.remove(`${id}.fwbin`).catch(() => {});
  await writeIndex(dir, list);
  useVersions.setState({ list });
}
