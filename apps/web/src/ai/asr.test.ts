import { describe, expect, it, vi } from "vitest";
import type { AsrMessage, AsrRequest } from "./asr-protocol";
import { AsrCancelledError, setAsrWorkerFactory, transcribe, type AsrProgress } from "./asr";

class FakeWorker {
  onmessage: ((e: MessageEvent<AsrMessage>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: AsrRequest[] = [];
  terminate = vi.fn();
  postMessage(m: AsrRequest) {
    this.sent.push(m);
  }
  emit(m: AsrMessage) {
    this.onmessage?.({ data: m } as MessageEvent<AsrMessage>);
  }
}

const req = () => ({ model: "fast" as const, device: "wasm" as const, audio: new Float32Array(32000), windows: [[0, 16000], [16000, 32000]] as [number, number][], language: "", task: "transcribe" as const });

describe("transcribe", () => {
  it("reports loading and listening, and gathers every window's words", async () => {
    const fake = new FakeWorker();
    setAsrWorkerFactory(() => fake);
    const seen: AsrProgress[] = [];
    const p = transcribe(req(), (x) => seen.push(x));
    expect(fake.sent[0]!.type).toBe("run");
    fake.emit({ type: "loading", loaded: 5, total: 10 });
    fake.emit({ type: "ready", device: "wasm" });
    fake.emit({ type: "words", done: 1, total: 2, words: [{ text: "hi", start: 0, end: 0.5 }] });
    fake.emit({ type: "words", done: 2, total: 2, words: [{ text: "there", start: 1, end: 1.4 }] });
    fake.emit({ type: "done" });
    expect((await p).map((w) => w.text)).toEqual(["hi", "there"]);
    expect(seen.map((s) => s.stage)).toEqual(["loading", "listening", "listening", "listening"]);
    expect(fake.terminate).not.toHaveBeenCalled();
  });

  it("keeps the model loaded for the next run", async () => {
    let made = 0;
    const fake = new FakeWorker();
    setAsrWorkerFactory(() => (made++, fake));
    const a = transcribe(req());
    fake.emit({ type: "done" });
    await a;
    const b = transcribe(req());
    fake.emit({ type: "done" });
    await b;
    expect(made).toBeLessThanOrEqual(1);
  });

  it("lets the model go after a quiet minute, and loads it again when needed", async () => {
    vi.useFakeTimers();
    try {
      let made = 0;
      const fake = new FakeWorker();
      setAsrWorkerFactory(() => (made++, fake));
      const a = transcribe(req());
      fake.emit({ type: "done" });
      await a;
      vi.advanceTimersByTime(59_000);
      expect(fake.terminate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(2_000);
      expect(fake.terminate).toHaveBeenCalledTimes(1);
      const b = transcribe(req());
      fake.emit({ type: "done" });
      await b;
      expect(made).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops the worker at once on cancel", async () => {
    const fake = new FakeWorker();
    setAsrWorkerFactory(() => fake);
    const ctl = new AbortController();
    const p = transcribe(req(), undefined, ctl.signal);
    ctl.abort();
    await expect(p).rejects.toBeInstanceOf(AsrCancelledError);
    expect(fake.terminate).toHaveBeenCalled();
  });

  it("passes on the model's error and starts clean next time", async () => {
    const fakes: FakeWorker[] = [];
    setAsrWorkerFactory(() => {
      const f = new FakeWorker();
      fakes.push(f);
      return f;
    });
    const p = transcribe(req());
    fakes[fakes.length - 1]!.emit({ type: "error", message: "out of memory" });
    await expect(p).rejects.toThrow("out of memory");
    const before = fakes.length;
    const q = transcribe(req());
    expect(fakes.length).toBe(before + 1);
    fakes[fakes.length - 1]!.emit({ type: "done" });
    await q;
  });
});
