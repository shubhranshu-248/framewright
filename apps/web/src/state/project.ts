import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { type ProjectFactory, type ProjectView, ProjectSession, loadEngine } from "@framewright/engine-wasm";
import { Autosave, type Dir, MemoryDir, OpfsDir, type Snapshot, flushOnHide } from "@framewright/storage";
import { setLutLoader } from "../player/luts";
import { setPictureLoader } from "../player/pictures";
import { originalFile } from "./media-files";

/**
 * The open project. The project data lives in the engine (CLAUDE.md 5.3);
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
  openDir?: () => Promise<Dir>;
  autosaveMs?: number;
}

let factory: ProjectFactory | null = null;
let autosave: Autosave | null = null;
let detach: (() => void) | null = null;

async function defaultDir(): Promise<Dir> {
  if (typeof navigator !== "undefined" && "storage" in navigator && "getDirectory" in navigator.storage) {
    return OpfsDir.open(["projects", "current"]);
  }
  return new MemoryDir();
}

/**
 * Load the engine, check for a crashed session and open the project.
 * After a clean close the last project reopens as it was; after a crash the
 * user chooses (see RecoveryBanner).
 */
export async function startProject(deps: StartDeps = {}): Promise<void> {
  try {
    factory = await (deps.loadFactory ?? loadEngine)();
    const dir = await (deps.openDir ?? defaultDir)();
    autosave = new Autosave(dir, () => current().toBytes(), { intervalMs: deps.autosaveMs ?? 2000 });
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
  const fps = session.view().media.map((m) => m.fingerprint);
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

/** The project as React sees it; re-renders only when the project changes. */
export function useProjectView(): ProjectView | null {
  const session = useProject((s) => s.session);
  return useSyncExternalStore(
    session ? (cb) => session.subscribe(cb) : noop,
    () => session?.view() ?? null,
  );
}
