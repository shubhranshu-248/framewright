import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { type ProjectFactory, type ProjectSettings, type ProjectView, ProjectSession, loadEngine } from "@framewright/engine-wasm";
import { Autosave, type Dir, MemoryDir, OpfsDir, type SaveState, type Snapshot, flushOnHide } from "@framewright/storage";
import { setLutLoader } from "../player/luts";
import { setPictureLoader } from "../player/pictures";
import { originalFile } from "./media-files";
import { count } from "../platform/usage";

/** The top bar's save badge: Saving…, Saved, or Not saved. */
export const useSaveState = create<SaveState>(() => ({ pending: false, savedAt: null, error: null }));

function newAutosave(dir: Dir, id: string): Autosave {
  useSaveState.setState({ pending: false, savedAt: null, error: null });
  return new Autosave(dir, () => current().toBytes(), {
    intervalMs: autosaveMs,
    onState: (st) => useSaveState.setState(st),
    exitMarks: exitMarks(),
    exitKey: `fw.cleanExit.${id}`,
  });
}

function exitMarks(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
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
export async function switchProject(id: string, seed?: Uint8Array | ({ name: string } & Partial<ProjectSettings>), notice: string | null = null): Promise<void> {
  if (!factory) throw new Error("the engine is not loaded");
  // Check the seed before closing anything, so a bad file leaves the open project alone.
  const seeded = seed instanceof Uint8Array ? ProjectSession.open(factory, seed) : seed ? ProjectSession.create(factory, seed) : null;
  if (!(await lockProject(id))) throw new Error(OTHER_TAB);
  detach?.();
  detach = null;
  await autosave?.close();
  const dir = await openDirFn(id);
  autosave = newAutosave(dir, id);
  const { snapshots } = await autosave.open();
  currentId = id;
  rememberLast(id);
  const good = seeded ? null : openNewestGood(factory, snapshots);
  const session = seeded ?? good?.session ?? ProjectSession.create(factory);
  attach(session, good?.skipped ? damagedNotice(good.skipped) : notice, !!seeded || !good || good.skipped > 0);
}

const OTHER_TAB = "This project is open in another tab or window. Edit it there, or close it there and reload this page.";

let releaseLock: (() => void) | null = null;

/**
 * Hold the project's lock for as long as it is open here, so a second tab
 * cannot open it too: both would autosave into one folder and prune each
 * other's saves. Releases the previous project's lock once this one is
 * held. True where the browser has no Web Locks.
 */
async function lockProject(id: string): Promise<boolean> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks) return true;
  return new Promise<boolean>((resolve) => {
    void locks
      .request(`framewright-project:${id}`, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(false);
          return undefined;
        }
        return new Promise<void>((release) => {
          if (releaseLock) releaseLock();
          releaseLock = release;
          resolve(true);
        });
      })
      .catch(() => resolve(true));
  });
}

/**
 * Open the newest autosave that opens: a save cut short (a crash mid-write,
 * a full disk) leaves a damaged newest file, and the one before it is
 * seconds older. Null when there are none or none opens.
 */
export function openNewestGood(f: ProjectFactory, snapshots: readonly { bytes: Uint8Array }[]): { session: ProjectSession; skipped: number } | null {
  for (let i = 0; i < snapshots.length; i++) {
    try {
      return { session: ProjectSession.open(f, snapshots[i]!.bytes), skipped: i };
    } catch {
      /* damaged: try the next older one */
    }
  }
  return null;
}

function damagedNotice(skipped: number): string {
  return `The latest autosave was damaged, so the one before it was opened${skipped > 1 ? ` (${skipped} newer saves skipped)` : ""}`;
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
    if (!(await lockProject(currentId))) throw new Error(OTHER_TAB);
    const dir = await openDirFn(currentId);
    autosave = newAutosave(dir, currentId);
    const { crashed, snapshots } = await autosave.open();
    if (crashed && snapshots.length > 0) {
      useProject.setState({ status: "recovery", snapshots });
      return;
    }
    void keepStorage();
    const good = openNewestGood(factory, snapshots);
    if (!good && snapshots.length > 0) throw new Error("None of this project's autosaves could be opened");
    attach(good?.session ?? ProjectSession.create(factory), good?.skipped ? damagedNotice(good.skipped) : null, !good || good.skipped > 0);
  } catch (e) {
    useProject.setState({ status: "error", error: e instanceof Error ? e.message : String(e) });
  }
}

/** Restore the chosen autosave after a crash. */
export function restoreSnapshot(index = 0): void {
  const snaps = useProject.getState().snapshots.slice(index);
  if (!factory || snaps.length === 0) return;
  count("crashes_recovered");
  const good = openNewestGood(factory, snaps);
  if (!good) {
    useProject.setState({ notice: "None of the autosaves could be opened. Start a new project; the old files stay in the browser's storage." });
    return;
  }
  attach(good.session, good.skipped ? damagedNotice(good.skipped) : "Restored from autosave", true);
}

/**
 * Replace the open project's content with `bytes` (a saved version) in
 * place: same project, same autosave folder, saved straight away. The
 * bytes are checked first, so a damaged version leaves the project alone.
 */
export function replaceOpenProject(bytes: Uint8Array, notice: string): void {
  if (!factory) throw new Error("the engine is not loaded");
  const session = ProjectSession.open(factory, bytes);
  attach(session, notice, true);
}

/**
 * Leave the crashed project as it is (its autosaves stay, and it stays in
 * Projects) and start a new, empty project beside it. Starting the empty
 * project in the same folder would push the crashed saves out within a
 * few seconds.
 */
export async function startFresh(): Promise<void> {
  if (!factory) return;
  await (await import("./projects")).newProject();
}

/**
 * Ask the browser to keep this site's storage (autosaves, recordings,
 * models) rather than clear it when the disk runs low. Browsers decide
 * without asking for an installed or often-used site.
 */
async function keepStorage(): Promise<void> {
  try {
    const st = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (st?.persist && !(await st.persisted?.())) await st.persist();
  } catch {
    /* not offered: storage stays best-effort */
  }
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
  releaseLock?.();
  releaseLock = null;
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
