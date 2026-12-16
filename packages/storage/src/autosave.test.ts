import { describe, expect, it } from "vitest";
import { Autosave } from "./autosave";
import { MemoryDir } from "./dir";

/** A fake clock and timer queue so tests control time exactly. */
function harness() {
  let t = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.push({ at: t + ms, fn, id });
      return id;
    },
    clearTimer: (id: unknown) => {
      const i = timers.findIndex((x) => x.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
    async advance(ms: number) {
      t += ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const due = timers[0];
        if (!due || due.at > t) break;
        timers.shift();
        due.fn();
        await new Promise((r) => setTimeout(r, 0));
      }
    },
  };
}

const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe("Autosave", () => {
  it("coalesces bursts of edits into one save per interval", async () => {
    const dir = new MemoryDir();
    const h = harness();
    let state = "v0";
    const a = new Autosave(dir, () => bytes(state), { intervalMs: 2000, ...h });
    await a.open();

    for (let i = 1; i <= 50; i++) {
      state = `v${i}`;
      a.changed();
      await h.advance(10);
    }
    await h.advance(2000);
    const snaps = await a.snapshots();
    expect(snaps).toHaveLength(1);
    expect(text(snaps[0]!.bytes)).toBe("v50");
  });

  it("keeps only the newest snapshots", async () => {
    const dir = new MemoryDir();
    const h = harness();
    let n = 0;
    const a = new Autosave(dir, () => bytes(`v${n}`), { keep: 3, ...h });
    await a.open();
    for (n = 1; n <= 6; n++) {
      a.changed();
      await a.flush();
    }
    const snaps = await a.snapshots();
    expect(snaps.map((s) => text(s.bytes))).toEqual(["v6", "v5", "v4"]);
  });

  it("detects a crash on the next open and offers the newest snapshot", async () => {
    const dir = new MemoryDir();
    const first = new Autosave(dir, () => bytes("before crash"));
    expect((await first.open()).crashed).toBe(false);
    first.changed();
    await first.flush();
    // No close(): the tab died.

    const second = new Autosave(dir, () => bytes("x"));
    const opened = await second.open();
    expect(opened.crashed).toBe(true);
    expect(text(opened.snapshots[0]!.bytes)).toBe("before crash");
  });

  it("does not report a crash after a clean close, and close saves pending edits", async () => {
    const dir = new MemoryDir();
    let state = "a";
    const first = new Autosave(dir, () => bytes(state), { intervalMs: 60_000 });
    await first.open();
    state = "last edit";
    first.changed();
    await first.close();

    const second = new Autosave(dir, () => bytes("x"));
    const opened = await second.open();
    expect(opened.crashed).toBe(false);
    expect(text(opened.snapshots[0]!.bytes)).toBe("last edit");
  });

  it("a reload counts as clean only when the last change reached the disk", async () => {
    const marks = new Map<string, string>();
    const store = { getItem: (k: string) => marks.get(k) ?? null, setItem: (k: string, v: string) => void marks.set(k, v), removeItem: (k: string) => void marks.delete(k) };
    const opts = { exitMarks: store, exitKey: "exit.p1", intervalMs: 60_000 };
    const dir = new MemoryDir();
    const first = new Autosave(dir, () => bytes("saved"), opts);
    await first.open();
    first.changed();
    await first.flush();
    expect(first.markCleanExit()).toBe(true);
    // The page closed without close(): the lock is still there.
    const second = new Autosave(dir, () => bytes("x"), opts);
    expect((await second.open()).crashed).toBe(false);
    expect(marks.size).toBe(0);

    // Leaving mid-save: the save the note names never reached the disk.
    const failing = { ...dir, read: dir.read.bind(dir), list: dir.list.bind(dir), remove: dir.remove.bind(dir), write: (n: string, d: Uint8Array) => (n.startsWith("autosave-") ? new Promise<void>(() => {}) : dir.write(n, d)) };
    const third = new Autosave(failing, () => bytes("y"), opts);
    await third.open();
    third.changed();
    void third.flush();
    expect(third.markCleanExit()).toBe(true);
    const fourth = new Autosave(dir, () => bytes("z"), opts);
    expect((await fourth.open()).crashed).toBe(true);

    // Back from the back-forward cache: an edit takes the note back.
    fourth.changed();
    await fourth.flush();
    expect(fourth.markCleanExit()).toBe(true);
    fourth.changed();
    expect(marks.size).toBe(0);
    const fifth = new Autosave(dir, () => bytes("w"), opts);
    expect((await fifth.open()).crashed).toBe(true);
  });

  it("continues numbering after reopening so new saves sort first", async () => {
    const dir = new MemoryDir();
    const a = new Autosave(dir, () => bytes("one"));
    await a.open();
    a.changed();
    await a.close();
    const b = new Autosave(dir, () => bytes("two"));
    await b.open();
    b.changed();
    await b.flush();
    expect(text((await b.snapshots())[0]!.bytes)).toBe("two");
  });

  it("does nothing when nothing changed", async () => {
    const dir = new MemoryDir();
    const a = new Autosave(dir, () => bytes("x"));
    await a.open();
    await a.flush();
    expect(await a.snapshots()).toHaveLength(0);
  });
});

describe("save state", () => {
  it("reports pending, saved and a failed save that a retry fixes", async () => {
    const dir = new MemoryDir();
    const states: { pending: boolean; error: string | null; saved: boolean }[] = [];
    const a = new Autosave(dir, () => new Uint8Array([1]), {
      setTimer: () => 0,
      clearTimer: () => {},
      onState: (s) => states.push({ pending: s.pending, error: s.error, saved: s.savedAt !== null }),
    });
    await a.open();
    a.changed();
    expect(states.at(-1)).toEqual({ pending: true, error: null, saved: false });
    await a.flush();
    expect(states.at(-1)).toEqual({ pending: false, error: null, saved: true });

    const write = dir.write.bind(dir);
    dir.write = async () => {
      throw new Error("disk full");
    };
    a.changed();
    await a.flush();
    expect(states.at(-1)).toEqual({ pending: true, error: "disk full", saved: true });
    dir.write = write;
    await a.flush();
    expect(states.at(-1)).toEqual({ pending: false, error: null, saved: true });
  });
});
