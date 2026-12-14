import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { BackgroundUnavailable, canExportInBackground, exportInBackground, setExportWorker, type WorkerLike } from "./background";
import type { FromWorker, StartExport, ToWorker } from "./background-protocol";
import type { ExportResult } from "./render";

const view = {
  name: "Test",
  fpsNum: 30,
  fpsDen: 1,
  width: 1920,
  height: 1080,
  sampleRate: 48000,
  media: [{ id: "m1", name: "cam.mp4", fingerprint: "fp1", duration: 10, hasVideo: true, hasAudio: false }],
  tracks: [{ id: "t1", kind: "video", name: "V1", clips: [{ id: "c1", media: "m1", start: 0, duration: 705600000 * 2, sourceIn: 0 }] }],
  markers: [],
} as unknown as ProjectView;

const result = { blob: null, frames: 60, seconds: 2, usedProxies: 0, codec: "avc", width: 1920, height: 1080, audioCodec: null, silent: false, loudness: null } satisfies ExportResult;

/** A stand-in worker that answers the start message with `reply`. */
function fakeWorker(reply: (job: StartExport, send: (m: FromWorker) => void) => void) {
  const sent: ToWorker[] = [];
  const w: WorkerLike & { terminated: boolean } = {
    terminated: false,
    onmessage: null,
    onerror: null,
    postMessage(m) {
      sent.push(m);
      if (m.type === "start") queueMicrotask(() => reply(m, (out) => w.onmessage?.({ data: out } as MessageEvent<FromWorker>)));
    },
    terminate() {
      w.terminated = true;
    },
  };
  setExportWorker(() => w);
  return { w, sent };
}

const source = vi.fn(async (fp: string) => (fp === "fp1" ? { blob: new Blob(["x"]), proxy: false } : null));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("exportInBackground", () => {
  it("hands the worker the files it needs and passes progress and the result back", async () => {
    const { w, sent } = fakeWorker((_job, send) => {
      send({ type: "progress", fraction: 0.5, note: "Frame 30 of 60" });
      send({ type: "done", result });
    });
    const notes: string[] = [];
    const out = await exportInBackground(view, source, { quality: "high", format: "mp4-h264", onProgress: (_f, n) => notes.push(n) });
    expect(out).toEqual(result);
    const start = sent[0] as StartExport;
    expect(Object.keys(start.sources)).toEqual(["fp1"]);
    expect(start.premixed).toBeNull();
    expect(start.opts.quality).toBe("high");
    expect(notes).toContain("Frame 30 of 60");
    expect(w.terminated).toBe(true);
  });

  it("lets the page take over when the worker fails before writing anything", async () => {
    fakeWorker((_job, send) => send({ type: "error", message: "WebGPU is not available", cancelled: false, early: true }));
    await expect(exportInBackground(view, source, { quality: "high" })).rejects.toBeInstanceOf(BackgroundUnavailable);
  });

  it("reports a failure part-way as a plain error", async () => {
    fakeWorker((_job, send) => send({ type: "error", message: "disk full", cancelled: false, early: false }));
    const e = await exportInBackground(view, source, { quality: "high" }).catch((x: Error) => x);
    expect(e).not.toBeInstanceOf(BackgroundUnavailable);
    expect((e as Error).message).toBe("disk full");
  });

  it("forwards a cancel to the worker", async () => {
    const abort = new AbortController();
    const { sent } = fakeWorker(() => abort.abort());
    const run = exportInBackground(view, source, { quality: "high", signal: abort.signal });
    await vi.waitFor(() => expect(sent.some((m) => m.type === "cancel")).toBe(true));
    // The worker answers a cancel by reporting it.
    void run.catch(() => {});
  });
});

describe("canExportInBackground", () => {
  it("keeps animated pictures, PNG sequences and FLAC on the page", () => {
    vi.stubGlobal("OffscreenCanvas", class {});
    vi.stubGlobal("Worker", class {});
    expect(canExportInBackground("mp4-h264")).toBe(true);
    expect(canExportInBackground("wav")).toBe(true);
    for (const f of ["gif", "webp", "png-seq", "flac"] as const) expect(canExportInBackground(f)).toBe(false);
  });

  it("needs workers that can draw", () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    expect(canExportInBackground("mp4-h264")).toBe(false);
  });
});
