import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { type ProjectFactory, type ProjectView, ProjectSession, loadEngine } from "@framewright/engine-wasm";
import { Autosave, type Dir, MemoryDir, OpfsDir, type SaveState, type Snapshot, flushOnHide } from "@framewright/storage";
import { setLutLoader } from "../player/luts";
import { setPictureLoader } from "../player/pictures";
import { originalFile } from "./media-files";

/** The top bar's save badge: Saving…, Saved, or Not saved. */
export const useSaveState = create<SaveState>(() => ({ pending: false, savedAt: null, error: null }));

function newAutosave(dir: Dir): Autosave {
  useSaveState.setState({ pending: false, savedAt: null, error: null });
  return new Autosave(dir, () => current().toBytes(), { intervalMs: autosaveMs, onState: (st) => useSaveState.setState(st) });
}

/** Write unsaved changes now (the badge's retry). */
export function saveNow(): Promise<void> {
  return autosave?.flush() ?? Promise.resolve();
}

/**
 * The open project. The project data lives in the engine;
 * this store only holds the session handle and the app-level status.
 */
interface ProjectState {
  status: "loading" | "ready" | "recovery" | "error";
  session: ProjectSession | null;
  /** Set while the user decides between restoring and starting fresh. */
  snapshots: Snapshot[];
  error: string | null;
  /** Last message for the status line, e.g. "Restored from autosave". */
  notice: string | null;
}

export const useProject = create<ProjectState>(() => ({
  status: "loading",
  session: null,
  snapshots: [],
  error: null,
  notice: null,
}));

export interface StartDeps {
  loadFactory?: () => Promise<ProjectFactory>;
  /** The autosave folder of project `id`. */
  openDir?: (id: string) => Promise<Dir>;
  autosaveMs?: number;
}

let factory: ProjectFactory | null = null;
let autosave: Autosave | null = null;
let detach: (() => void) | null = null;
let openDirFn: (id: string) => Promise<Dir> = defaultDir;
let autosaveMs = 2000;

/** The first project ever opened lives in "current"; others get their own folders. */
export const FIRST_PROJECT = "current";
const LAST_KEY = "fw.lastProject";
let currentId = FIRST_PROJECT;

/** Id of the open project's autosave folder. */
export function projectId(): string {
  return currentId;
}

function lastProject(): string {
  try {
    return globalThis.localStorage?.getItem(LAST_KEY) || FIRST_PROJECT;
  } catch {
    return FIRST_PROJECT;
  }
}

function rememberLast(id: string): void {
  try {
    globalThis.localStorage?.setItem(LAST_KEY, id);
  } catch {
    /* private mode: the first project opens next time */
  }
}

async function defaultDir(id: string): Promise<Dir> {
  if (typeof navigator !== "undefined" && "storage" in navigator && "getDirectory" in navigator.storage) {
    return OpfsDir.open(["projects", id]);
  }
  return new MemoryDir();
}

/**
 * Close the open project cleanly and open project `id`: from `seed` bytes
 * when given (a file or a template), as a new empty project when `seed` is
 * a name, else from its newest autosave, else empty.
 */
export async function switchProject(id: string, seed?: Uint8Array | { name: string }, notice: string | null = null): Promise<void> {
  if (!factory) throw new Error("the engine is not loaded");
  // Check the seed before closing anything, so a bad file leaves the open project alone.
  const seeded = seed instanceof Uint8Array ? ProjectSession.open(factory, seed) : seed ? ProjectSession.create(factory, seed) : null;
  detach?.();
  detach = null;
  await autosave?.close();
  const dir = await openDirFn(id);
  autosave = newAutosave(dir);
  const { snapshots } = await autosave.open();
  currentId = id;
  rememberLast(id);
  const newest = snapshots[0];
  const session = seeded ?? (newest ? ProjectSession.open(factory, newest.bytes) : ProjectSession.create(factory));
  attach(session, notice, !!seeded || !newest);
}

/**
 * Load the engine, check for a crashed session and open the project.
 * After a clean close the last project reopens as it was; after a crash the
 * user chooses (see RecoveryBanner).
 */
export async function startProject(deps: StartDeps = {}): Promise<void> {
  try {
    factory = await (deps.loadFactory ?? loadEngine)();
    openDirFn = deps.openDir ?? defaultDir;
    autosaveMs = deps.autosaveMs ?? 2000;
    currentId = lastProject();
    const dir = await openDirFn(currentId);
    autosave = newAutosave(dir);
    const { crashed, snapshots } = await autosave.open();
    if (crashed && snapshots.length > 0) {
      useProject.setState({ status: "recovery", snapshots });
      return;
    }
    const newest = snapshots[0];
    attach(newest ? ProjectSession.open(factory, newest.bytes) : ProjectSession.create(factory), null, !newest);
  } catch (e) {
    useProject.setState({ status: "error", error: e instanceof Error ? e.message : String(e) });
  }
}

/** Restore the chosen autosave after a crash. */
export function restoreSnapshot(index = 0): void {
  const snap = useProject.getState().snapshots[index];
  if (!factory || !snap) return;
  attach(ProjectSession.open(factory, snap.bytes), "Restored from autosave", true);
}

/** Ignore the crashed session's autosaves and start an empty project. */
export function startFresh(): void {
  if (!factory) return;
  attach(ProjectSession.create(factory), null, true);
}

function attach(session: ProjectSession, notice: string | null, saveNow: boolean): void {
  detach?.();
  const prev = useProject.getState().session;
  const offChange = session.subscribe(() => autosave?.changed());
  const offHide = typeof window !== "undefined" && autosave ? flushOnHide(autosave) : () => {};
  detach = () => {
    offChange();
    offHide();
  };
  setPictureLoader(originalFile);
  setLutLoader((id) => {
    const size = session.view().luts?.find((l) => l.id === id)?.size;
    const data = size ? session.lutData(id) : null;
    return size && data ? { size, data } : null;
  });
  useProject.setState({ status: "ready", session, snapshots: [], error: null, notice });
  prev?.close();
  // Reopen the project's files from last time where the browser allows it.
  const fps = session
    .view()
    .media.map((m) => m.fingerprint)
    .filter((fp) => !fp.startsWith("seq:"));
  if (fps.length > 0) void import("./file-links").then((l) => l.restoreLinks(fps));
  // A restored or new project is saved straight away, so the next open
  // finds it rather than older snapshots.
  if (saveNow) autosave?.changed();
}

function current(): ProjectSession {
  const s = useProject.getState().session;
  if (!s) throw new Error("no project open");
  return s;
}

/** Flush and close cleanly (tests, and the desktop app's close handler). */
export async function closeProject(): Promise<void> {
  detach?.();
  detach = null;
  await autosave?.close();
  useProject.getState().session?.close();
  useProject.setState({ status: "loading", session: null, snapshots: [], notice: null });
  autosave = null;
}

const noop = () => () => {};

/** The whole project's timeline, even while editing inside a compound clip (export, delivery). */
export function useRootView(): ProjectView | null {
  const session = useProject((s) => s.session);
  return useSyncExternalStore(
    session ? (cb) => session.subscribe(cb) : noop,
    () => session?.rootView() ?? null,
  );
}

/** The project as React sees it; re-renders only when the project changes. */
export function useProjectView(): ProjectView | null {
  const session = useProject((s) => s.session);
  return useSyncExternalStore(
    session ? (cb) => session.subscribe(cb) : noop,
    () => session?.view() ?? null,
  );
}
