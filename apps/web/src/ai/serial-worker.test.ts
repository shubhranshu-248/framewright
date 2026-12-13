import { describe, expect, it } from "vitest";
import { SerialWorker } from "./serial-worker";

/** A worker that answers each request with "loading" then "done:<id>", after a tick. */
class FakeWorker {
  static made = 0;
  static live = 0;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = false;
  constructor() {
    FakeWorker.made++;
    FakeWorker.live++;
  }
  postMessage(req: { id: string; fail?: boolean }) {
    setTimeout(() => {
      if (this.terminated) return;
      if (req.fail) return this.onerror?.({ message: "boom" } as ErrorEvent);
      this.onmessage?.({ data: "loading" } as MessageEvent);
      this.onmessage?.({ data: `done:${req.id}` } as MessageEvent);
    }, 1);
  }
  terminate() {
    if (!this.terminated) FakeWorker.live--;
    this.terminated = true;
  }
}

const make = () => new FakeWorker() as unknown as Worker;

describe("SerialWorker", () => {
  it("runs jobs one at a time in one worker", async () => {
    FakeWorker.made = 0;
    const sw = new SerialWorker<string>(make, 5);
    const seen: string[] = [];
    const job = (id: string) => sw.run(id, { request: { id }, onError: () => {}, onMessage: (m) => (seen.push(m), m.startsWith("done")) });
    const [a, b] = await Promise.all([job("a"), job("b")]);
    expect([a, b]).toEqual([true, true]);
    expect(seen).toEqual(["loading", "done:a", "loading", "done:b"]);
    expect(FakeWorker.made).toBe(1);
  });

  it("restarts after a crash or a cancel, and lets the worker go when idle", async () => {
    await new Promise((r) => setTimeout(r, 20));
    FakeWorker.made = 0;
    FakeWorker.live = 0;
    const sw = new SerialWorker<string>(make, 5);
    let err = "";
    const bad = sw.run("x", { request: { id: "x", fail: true }, onError: (m) => (err = m), onMessage: () => false });
    const slow = sw.run("y", { request: { id: "y" }, onError: () => {}, onMessage: (m) => m.startsWith("done") });
    const queued = sw.run("z", { request: { id: "z" }, onError: () => {}, onMessage: (m) => m.startsWith("done") });
    expect(sw.has("z")).toBe(true);
    sw.cancel("z");
    expect(await bad).toBe(false);
    expect(err).toBe("boom");
    expect(await slow).toBe(true);
    expect(await queued).toBe(false);
    expect(FakeWorker.made).toBe(2);
    await new Promise((r) => setTimeout(r, 20));
    expect(FakeWorker.live).toBe(0);
  });
});
