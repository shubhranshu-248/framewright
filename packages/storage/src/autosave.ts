/**
 * Autosave and crash recovery (R14: never lose work).
 *
 * - Every change schedules a save; saves are coalesced so at most one runs
 *   every `intervalMs`, and a pending save is flushed when the window is
 *   hidden or closed.
 * - Each save is a new numbered snapshot; the newest `keep` are kept, so a
 *   damaged last write still leaves the one before it.
 * - A session lock is written when a project opens and removed on a clean
 *   close. Finding the lock on the next open means the app did not close
 *   cleanly, and the snapshots are offered for recovery.
 * - A tab that is reloaded or closed gets no chance to remove the lock (file
 *   writes do not finish while a page unloads), so on leaving with nothing
 *   left to save it notes a clean exit in synchronous storage instead.
 */

import type { Dir } from "./dir";

const LOCK = "session.lock";
const SNAP = /^autosave-(\d{8})\.fwbin$/;

export interface Snapshot {
  name: string;
  seq: number;
  bytes: Uint8Array;
}

export interface OpenResult {
  /** True when the previous session ended without a clean close. */
  crashed: boolean;
  /** Snapshots, newest first. */
  snapshots: Snapshot[];
}

/** What the "Saved" badge shows. */
export interface SaveState {
  /** Changes not yet written (waiting for the timer or being written). */
  pending: boolean;
  /** When the last save finished (epoch ms), or null before the first. */
  savedAt: number | null;
  /** Why the last save failed; null once one succeeds. */
  error: string | null;
}

/** Synchronous key-value storage (localStorage) for clean-exit notes. */
export interface ExitMarks {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AutosaveOptions {
  /** Where clean exits are noted, under `exitKey`; without both, any exit but close() counts as a crash. */
  exitMarks?: ExitMarks;
  exitKey?: string;
  /** Told whenever the save state changes. */
  onState?: (s: SaveState) => void;
  intervalMs?: number;
  keep?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

export class Autosave {
  private readonly intervalMs: number;
  private readonly keep: number;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (id: unknown) => void;
  private seq = 0;
  private timer: unknown = null;
  private dirty = false;
  private lastSave = -Infinity;
  private inFlight: Promise<void> = Promise.resolve();
  private writing = 0;
  private savedAt: number | null = null;
  private error: string | null = null;
  private readonly onState: (s: SaveState) => void;
  private readonly marks: { store: ExitMarks; key: string } | null;
  private token = "";
  private marked = false;

  constructor(
    private readonly dir: Dir,
    private readonly serialise: () => Uint8Array,
    opts: AutosaveOptions = {},
  ) {
    this.onState = opts.onState ?? (() => {});
    this.marks = opts.exitMarks && opts.exitKey ? { store: opts.exitMarks, key: opts.exitKey } : null;
    this.intervalMs = opts.intervalMs ?? 2000;
    this.keep = opts.keep ?? 5;
    this.now = opts.now ?? (() => performance.now());
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  }

  /** Call once when the project opens. */
  async open(): Promise<OpenResult> {
    const lock = await this.dir.read(LOCK);
    const snapshots = await this.snapshots();
    const crashed = lock !== null && !this.exitedCleanly(new TextDecoder().decode(lock), snapshots[0]?.seq ?? 0);
    this.seq = snapshots[0]?.seq ?? 0;
    this.token = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    this.unmark(true);
    await this.dir.write(LOCK, new TextEncoder().encode(this.token));
    this.lastSave = this.now();
    return { crashed, snapshots };
  }

  /** Call after every committed edit. */
  changed(): void {
    this.unmark();
    const was = this.dirty;
    this.dirty = true;
    if (!was) this.report();
    if (this.timer !== null) return;
    const wait = Math.max(0, this.lastSave + this.intervalMs - this.now());
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.flush();
    }, wait);
  }

  /** Save now if anything changed (window hidden, before export, on close). */
  flush(): Promise<void> {
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
    if (!this.dirty) return this.inFlight;
    this.dirty = false;
    // Serialise on the caller's turn so the snapshot is exactly the
    // state at this moment, then write in order behind earlier saves.
    const bytes = this.serialise();
    this.lastSave = this.now();
    const seq = ++this.seq;
    this.writing++;
    this.inFlight = this.inFlight
      .then(() => this.writeSnapshot(seq, bytes))
      .then(
        () => {
          this.savedAt = Date.now();
          this.error = null;
        },
        (e: unknown) => {
          // Keep the changes marked unsaved so the next edit, or a retry, writes them.
          this.dirty = true;
          this.error = e instanceof Error ? e.message : String(e);
        },
      )
      .finally(() => {
        this.writing--;
        this.report();
      });
    return this.inFlight;
  }

  /** The badge's state now. */
  state(): SaveState {
    return { pending: this.dirty || this.writing > 0, savedAt: this.savedAt, error: this.error };
  }

  private report(): void {
    this.onState(this.state());
  }

  /** Clean close: save, then drop the session lock. */
  async close(): Promise<void> {
    await this.flush();
    await this.dir.remove(LOCK);
    this.unmark(true);
  }

  /**
   * The page is going away (reload, tab closed): call after flush(). Notes
   * which save holds the last change; the next open counts the exit as
   * clean only if that save made it to disk. An edit after this (the page
   * came back from the back-forward cache) takes the note back.
   */
  markCleanExit(): boolean {
    if (!this.marks || !this.token || this.dirty) return false;
    try {
      this.marks.store.setItem(this.marks.key, `${this.token}#${this.seq}`);
      this.marked = true;
    } catch {
      return false;
    }
    return true;
  }

  private exitedCleanly(lock: string, newest: number): boolean {
    if (!this.marks || lock === "") return false;
    try {
      return this.marks.store.getItem(this.marks.key) === `${lock}#${newest}`;
    } catch {
      return false;
    }
  }

  /** Take back the clean-exit note: always with `force`, else only one this session made. */
  private unmark(force = false): void {
    if (!this.marks || (!force && !this.marked)) return;
    this.marked = false;
    try {
      this.marks.store.removeItem(this.marks.key);
    } catch {
      /* private mode: no notes, so exits count as crashes as before */
    }
  }

  async snapshots(): Promise<Snapshot[]> {
    const names = (await this.dir.list()).filter((n) => SNAP.test(n));
    const snaps: Snapshot[] = [];
    for (const name of names) {
      const bytes = await this.dir.read(name);
      if (bytes && bytes.length > 0) snaps.push({ name, seq: Number(SNAP.exec(name)![1]), bytes });
    }
    return snaps.sort((a, b) => b.seq - a.seq);
  }

  private async writeSnapshot(seq: number, bytes: Uint8Array) {
    await this.dir.write(`autosave-${String(seq).padStart(8, "0")}.fwbin`, bytes);
    const old = (await this.dir.list())
      .map((n) => SNAP.exec(n))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => Number(m[1]))
      .sort((a, b) => b - a)
      .slice(this.keep);
    for (const s of old) await this.dir.remove(`autosave-${String(s).padStart(8, "0")}.fwbin`);
  }
}

/** Flush on hide and close, the moments a browser may kill the page. */
export function flushOnHide(autosave: Autosave, target: Window = window): () => void {
  const onHide = () => {
    if (document.visibilityState === "hidden") void autosave.flush();
  };
  const onPageHide = () => {
    void autosave.flush();
    autosave.markCleanExit();
  };
  target.document.addEventListener("visibilitychange", onHide);
  target.addEventListener("pagehide", onPageHide);
  return () => {
    target.document.removeEventListener("visibilitychange", onHide);
    target.removeEventListener("pagehide", onPageHide);
  };
}
