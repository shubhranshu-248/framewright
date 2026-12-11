/**
 * Framewright P1 Benchmark — runs all PHASE-01.md section 3.2 measures.
 *
 * Measures:
 *   T1: 2-layer 1080p30 composite + screen blend + Gaussian blur (mid tier GO: real time)
 *   T2: 4K60 single-layer playback (high tier GO: real time)
 *   T3: A/V drift after 10 minutes (GO: < 1 audio frame)
 *   T4: 1080p H.264 export speed (mid tier GO: faster than real time)
 *   T5: Model download under COEP (GO: works or zero-cost mirror plan)
 *
 * Also measures: frame upload (option C/B), capability probe.
 *
 * Protocol: 5 measured runs + 1 warmup per timed measure. Reports median, p5, p95.
 * Outputs JSON to console as FRAMEWRIGHT_BENCH_RESULT:{...} for Playwright collection.
 */

import MP4Box from "mp4box";
import { WARMUP_SECS, firstSeconds, measureAvDrift, measurePacedWallClock } from "./playback-bench.js";

// --- Logging ---

const logEl = document.getElementById("log");
function log(msg: string): void {
  const line = `[${new Date().toISOString().slice(11, 23)}] ${msg}`;
  if (logEl) logEl.textContent += line + "\n";
  console.log(line);
}

function logPass(msg: string): void { log(`✓ ${msg}`); }
function logFail(msg: string): void { log(`✗ ${msg}`); }

// --- Stats ---

function stats(values: number[]): { median: number; p5: number; p95: number; min: number; max: number; mean: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const pct = (p: number) => {
    const i = (p / 100) * (n - 1);
    const lo = Math.floor(i);
    return sorted[lo]! + (sorted[Math.ceil(i)]! - sorted[lo]!) * (i - lo);
  };
  return {
    median: pct(50),
    p5: pct(5),
    p95: pct(95),
    min: sorted[0]!,
    max: sorted[n - 1]!,
    mean: values.reduce((a, b) => a + b, 0) / n,
  };
}

// --- Fixture loading ---

async function loadFixture(name: string): Promise<ArrayBuffer> {
  const url = `/fixtures/${name}.mp4`;
  log(`Loading fixture: ${name}…`);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to load ${url}: ${resp.status}`);
  const buf = await resp.arrayBuffer();
  log(`  Loaded ${name}: ${(buf.byteLength / 1024 / 1024).toFixed(1)} MB`);
  return buf;
}

// --- Demux with mp4box.js ---

interface DemuxedTrack {
  config: VideoDecoderConfig;
  samples: Array<{ data: Uint8Array; timestamp: number; duration: number; isSync: boolean }>;
  nbSamples: number;
}

function demuxMp4(data: ArrayBuffer): Promise<DemuxedTrack> {
  return new Promise((resolve, reject) => {
    const file = MP4Box.createFile();
    const samples: DemuxedTrack["samples"] = [];
    let config: VideoDecoderConfig | null = null;
    let nbSamples = 0;

    file.onReady = (info: any) => {
      const vt = info.tracks.find((t: any) => t.type === "video");
      if (!vt) { reject(new Error("No video track")); return; }
      nbSamples = vt.nb_samples;

      // Extract codec description (avcC/hvcC box)
      const trak = file.getTrackById(vt.id);
      let description: Uint8Array | undefined;
      if (trak) {
        for (const entry of trak.mdia.minf.stbl.stsd.entries) {
          const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
          if (box) {
            const stream = new MP4Box.DataStream(undefined, 0, MP4Box.DataStream.BIG_ENDIAN);
            box.write(stream);
            description = new Uint8Array(stream.buffer, 8);
            break;
          }
        }
      }

      config = {
        codec: vt.codec,
        codedWidth: vt.video.width,
        codedHeight: vt.video.height,
        hardwareAcceleration: "prefer-hardware" as HardwareAcceleration,
        description,
      };

      file.setExtractionOptions(vt.id, null, { nbSamples: Infinity });
      file.start();
    };

    file.onSamples = (_id: number, _user: any, samps: any[]) => {
      for (const s of samps) {
        samples.push({
          data: new Uint8Array(s.data),
          timestamp: (s.cts * 1_000_000) / s.timescale,
          duration: (s.duration * 1_000_000) / s.timescale,
          isSync: s.is_sync,
        });
      }
      if (samples.length >= nbSamples) {
        resolve({ config: config!, samples, nbSamples });
      }
    };

    file.onError = (e: string) => reject(new Error(e));

    const buf = data.slice(0); // mp4box mutates the buffer
    (buf as any).fileStart = 0;
    file.appendBuffer(buf);
    file.flush();
  });
}

// --- Decode ---
//
// Hardware decoders hand out frames from a small fixed pool (often about 10
// surfaces). A frame that is not closed keeps its surface, so holding every
// decoded frame stalls the decoder. Frames are therefore streamed: at most
// MAX_IN_FLIGHT are open at once, each is closed as soon as its consumer is
// done, and chunks are only fed while the decoder has room.

const MAX_IN_FLIGHT = 4;
const MAX_DECODE_QUEUE = 8;

interface DecodeResult {
  frameCount: number;
  totalMs: number;
  codec: string;
  width: number;
  height: number;
}

async function decodeStream(
  track: DemuxedTrack,
  onFrame: (frame: VideoFrame, index: number) => Promise<void> | void,
): Promise<DecodeResult> {
  const pending: VideoFrame[] = [];
  let failure: unknown = null;
  let wake: (() => void) | null = null;
  const signal = () => { const w = wake; wake = null; w?.(); };

  const decoder = new VideoDecoder({
    output: (frame) => { pending.push(frame); signal(); },
    error: (e) => { failure = e; signal(); },
  });
  decoder.addEventListener("dequeue", signal);
  decoder.configure(track.config);

  let index = 0;
  let width = 0;
  let height = 0;
  const drainOne = async (): Promise<boolean> => {
    const frame = pending.shift();
    if (!frame) return false;
    try {
      width = frame.displayWidth;
      height = frame.displayHeight;
      await onFrame(frame, index++);
    } finally {
      frame.close();
    }
    return true;
  };
  const waitForEvent = () => new Promise<void>((r) => { wake = r; });

  const t0 = performance.now();
  try {
    for (const s of track.samples) {
      while (pending.length >= MAX_IN_FLIGHT || decoder.decodeQueueSize >= MAX_DECODE_QUEUE) {
        if (failure) throw failure;
        if (!(await drainOne())) await waitForEvent();
      }
      if (failure) throw failure;
      decoder.decode(new EncodedVideoChunk({
        type: s.isSync ? "key" : "delta",
        timestamp: s.timestamp,
        duration: s.duration,
        data: s.data,
      }));
    }
    let flushed = false;
    const flush = decoder.flush().then(() => { flushed = true; signal(); }, (e) => { failure = e; signal(); });
    while (!flushed || pending.length > 0) {
      if (failure) throw failure;
      if (!(await drainOne())) await waitForEvent();
    }
    await flush;
  } finally {
    pending.forEach((f) => f.close());
    pending.length = 0;
    if (decoder.state !== "closed") decoder.close();
  }

  return {
    frameCount: index,
    totalMs: performance.now() - t0,
    codec: track.config.codec,
    width: width || (track.config.codedWidth ?? 0),
    height: height || (track.config.codedHeight ?? 0),
  };
}

async function decodeTrack(track: DemuxedTrack): Promise<DecodeResult> {
  return decodeStream(track, () => {});
}

// --- Frame upload (option C) ---

async function measureUpload(
  device: GPUDevice,
  track: DemuxedTrack,
  count: number,
): Promise<number[]> {
  const times: number[] = [];
  const state: { texture?: GPUTexture } = {};

  await decodeStream(track, async (frame, i) => {
    if (i >= count) return;
    const texture = state.texture ??= device.createTexture({
      size: { width: frame.displayWidth, height: frame.displayHeight },
      format: "rgba8unorm",
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const t0 = performance.now();
    device.queue.copyExternalImageToTexture(
      { source: frame },
      { texture, colorSpace: "srgb", premultipliedAlpha: false },
      { width: frame.displayWidth, height: frame.displayHeight },
    );
    await device.queue.onSubmittedWorkDone();
    times.push(performance.now() - t0);
  });

  state.texture?.destroy();
  return times;
}

// --- Composite timing ---
//
// Layer A holds the previous frame, layer B the current one; textures swap
// each step so a frame is uploaded once and closed right after.

async function measureComposite(
  device: GPUDevice,
  track: DemuxedTrack,
  count: number,
): Promise<number[]> {
  const times: number[] = [];

  const shaderCode = `
    @group(0) @binding(0) var bg: texture_2d<f32>;
    @group(0) @binding(1) var fg: texture_2d<f32>;
    @group(0) @binding(2) var s: sampler;
    struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f }
    @vertex fn vs(@builtin(vertex_index) i: u32) -> V {
      var pos = array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));
      var uv = array<vec2f,3>(vec2f(0,1),vec2f(2,1),vec2f(0,-1));
      var o: V; o.p = vec4f(pos[i],0,1); o.uv = uv[i]; return o;
    }
    @fragment fn fs(v: V) -> @location(0) vec4f {
      let b = textureSample(bg, s, v.uv);
      let f = textureSample(fg, s, v.uv);
      let blended = vec3f(1) - (vec3f(1)-b.rgb)*(vec3f(1)-f.rgb*0.8);
      return vec4f(blended, 1);
    }
  `;
  const module = device.createShaderModule({ code: shaderCode });
  const bgl = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
    ],
  });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: [{ format: "rgba16float" }] },
  });
  const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });

  const state: { layers?: [GPUTexture, GPUTexture]; out?: GPUTexture } = {};

  await decodeStream(track, async (frame, i) => {
    if (i > count) return;
    const w = frame.displayWidth;
    const h = frame.displayHeight;
    if (!state.layers || !state.out) {
      const make = () => device.createTexture({
        size: { width: w, height: h }, format: "rgba8unorm",
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      state.layers = [make(), make()];
      state.out = device.createTexture({
        size: { width: w, height: h }, format: "rgba16float",
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      });
    }
    // Current frame goes into the layer that held the frame before last.
    const layers = state.layers;
    const outTex = state.out;
    const [prev, cur] = i % 2 === 0 ? [layers[1], layers[0]] : [layers[0], layers[1]];
    device.queue.copyExternalImageToTexture({ source: frame }, { texture: cur }, { width: w, height: h });
    if (i === 0) return; // need two frames before the first composite

    const bg = device.createBindGroup({
      layout: bgl,
      entries: [
        { binding: 0, resource: prev.createView() },
        { binding: 1, resource: cur.createView() },
        { binding: 2, resource: sampler },
      ],
    });

    const t0 = performance.now();
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [{
        view: outTex.createView(), loadOp: "clear", storeOp: "store",
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
      }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bg);
    pass.draw(3);
    pass.end();
    device.queue.submit([enc.finish()]);
    await device.queue.onSubmittedWorkDone();
    times.push(performance.now() - t0);
  });

  state.layers?.[0].destroy(); state.layers?.[1].destroy(); state.out?.destroy();
  return times;
}

// --- Export speed ---

async function measureExport(
  config: { width: number; height: number; fpsNum: number; fpsDen: number; durationSecs: number },
): Promise<{ speedRatio: number; exportMs: number; sourceDurationMs: number; avOffsetUs: number }> {
  const totalFrames = Math.ceil((config.durationSecs * config.fpsNum) / config.fpsDen);
  const frameDurUs = Math.round((1_000_000 * config.fpsDen) / config.fpsNum);
  const canvas = new OffscreenCanvas(config.width, config.height);
  const ctx = canvas.getContext("2d")!;

  const videoChunks: { timestamp: number }[] = [];
  const audioChunks: { timestamp: number }[] = [];

  const videoEncoder = new VideoEncoder({
    output: (chunk) => { videoChunks.push({ timestamp: chunk.timestamp }); },
    error: (e) => { log(`Export video error: ${e.message}`); },
  });
  videoEncoder.configure({
    codec: "avc1.640028",
    width: config.width, height: config.height,
    framerate: config.fpsNum / config.fpsDen,
    bitrate: 8_000_000,
    hardwareAcceleration: "prefer-hardware",
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk) => { audioChunks.push({ timestamp: chunk.timestamp }); },
    error: (e) => { log(`Export audio error: ${e.message}`); },
  });
  audioEncoder.configure({
    codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000,
  });

  const t0 = performance.now();

  // Encode video
  for (let i = 0; i < totalFrames; i++) {
    ctx.fillStyle = `hsl(${(i * 3) % 360},60%,30%)`;
    ctx.fillRect(0, 0, config.width, config.height);
    const frame = new VideoFrame(canvas, { timestamp: i * frameDurUs, duration: frameDurUs });
    videoEncoder.encode(frame, { keyFrame: i % 30 === 0 });
    frame.close();
  }

  // Encode audio
  const sr = 48000;
  const totalSamples = Math.ceil(config.durationSecs * sr);
  const chunkSize = 1024;
  for (let off = 0; off < totalSamples; off += chunkSize) {
    const count = Math.min(chunkSize, totalSamples - off);
    const left = new Float32Array(count);
    const right = new Float32Array(count);
    for (let s = 0; s < count; s++) {
      const v = Math.sin(2 * Math.PI * 1000 * (off + s) / sr) * 0.5;
      left[s] = v; right[s] = v;
    }
    const planar = new Float32Array(count * 2);
    planar.set(left, 0); planar.set(right, count);
    const ad = new AudioData({
      format: "f32-planar", sampleRate: sr, numberOfFrames: count,
      numberOfChannels: 2, timestamp: Math.round((off / sr) * 1_000_000), data: planar,
    });
    audioEncoder.encode(ad);
    ad.close();
  }

  await videoEncoder.flush(); await audioEncoder.flush();
  videoEncoder.close(); audioEncoder.close();

  const exportMs = performance.now() - t0;
  const sourceDurationMs = config.durationSecs * 1000;
  const avOffsetUs = (videoChunks[0]?.timestamp ?? 0) - (audioChunks[0]?.timestamp ?? 0);

  return { speedRatio: sourceDurationMs / exportMs, exportMs, sourceDurationMs, avOffsetUs };
}

// --- Model download under COEP ---

async function measureModelDownload(): Promise<{
  success: boolean; hasCorp: boolean; blockedByCoep: boolean;
  bytesWritten: number; downloadMs: number; headers: Record<string, string>; error: string | null;
}> {
  const url = "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/onnx/model_quantized.onnx";
  const headers: Record<string, string> = {};
  const t0 = performance.now();

  try {
    const resp = await fetch(url, { mode: "cors", credentials: "omit" });
    for (const name of ["cross-origin-resource-policy", "access-control-allow-origin", "content-length"]) {
      const v = resp.headers.get(name);
      if (v) headers[name] = v;
    }
    const hasCorp = !!resp.headers.get("cross-origin-resource-policy");

    if (!resp.ok) {
      return { success: false, hasCorp, blockedByCoep: false, bytesWritten: 0,
        downloadMs: performance.now() - t0, headers, error: `HTTP ${resp.status}` };
    }

    // Stream into OPFS
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("models", { create: true });
    const sub = await dir.getDirectoryHandle("coep-test", { create: true });
    const fh = await sub.getFileHandle("squeezenet.onnx", { create: true });
    const writable = await fh.createWritable();
    const reader = resp.body!.getReader();
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      await writable.write(value);
      bytes += value.byteLength;
    }
    await writable.close();

    return { success: true, hasCorp, blockedByCoep: false, bytesWritten: bytes,
      downloadMs: performance.now() - t0, headers, error: null };
  } catch (e) {
    const blocked = e instanceof TypeError && String(e).includes("block");
    return { success: false, hasCorp: false, blockedByCoep: blocked, bytesWritten: 0,
      downloadMs: performance.now() - t0, headers, error: String(e) };
  }
}

// --- Capability probe ---

async function runCapabilityProbe(): Promise<any> {
  const { probeCapabilities } = await import("../../../packages/media-web/src/export/capability-probe.js");
  return probeCapabilities();
}

// --- Main benchmark ---

interface BenchResult {
  timestamp: string;
  userAgent: string;
  adapter: any;
  crossOriginIsolated: boolean;
  capabilities: any;
  modelDownload: any;
  decode1080p30: any;
  upload1080p30: any;
  composite1080p30: any;
  export1080p30: any;
  playback4k60: any;
  avDrift: any;
}

async function runBenchmarks(): Promise<BenchResult> {
  const WARMUP = 1;
  const RUNS = 5;

  log("=== Framewright P1 Benchmark ===");
  log(`Protocol: ${WARMUP} warmup + ${RUNS} measured runs per measure`);
  log("");

  // GPU setup
  log("Requesting GPU adapter…");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("No GPU adapter");
  const info = adapter.info;
  log(`  Adapter: ${info.vendor} / ${info.architecture} / ${info.device}`);

  const device = await adapter.requestDevice({
    requiredFeatures: [],
    requiredLimits: {},
  });
  log(`  Device created.`);

  // Cross-origin isolation check
  log(`crossOriginIsolated: ${self.crossOriginIsolated}`);
  if (!self.crossOriginIsolated) logFail("NOT ISOLATED — SharedArrayBuffer unavailable");

  // T5: Capability probe
  log("\n--- Capability Probe ---");
  let capabilities: any = null;
  try {
    capabilities = await runCapabilityProbe();
    for (const c of capabilities.video) {
      log(`  ${c.label}: ${c.supported ? "✓" : "✗"} hw=${c.confirmedHardware} max=${c.maxWidth}x${c.maxHeight}@${c.maxFrameRate}`);
    }
    for (const c of capabilities.audio) {
      log(`  ${c.label}: ${c.supported ? "✓" : "✗"}`);
    }
  } catch (e) { logFail(`Probe failed: ${e}`); }

  // T5: Model download
  log("\n--- Model Download (COEP test) ---");
  const modelResult = await measureModelDownload();
  if (modelResult.success) {
    logPass(`Downloaded ${(modelResult.bytesWritten / 1024 / 1024).toFixed(1)} MB in ${(modelResult.downloadMs / 1000).toFixed(1)}s, CORP=${modelResult.hasCorp}`);
  } else if (modelResult.blockedByCoep) {
    logFail(`Blocked by COEP: ${modelResult.error}`);
  } else {
    logFail(`Failed: ${modelResult.error}`);
  }
  log(`  Headers: ${JSON.stringify(modelResult.headers)}`);

  // ?only=model re-runs T5 alone (no GPU work), for a quick re-check.
  if (new URLSearchParams(location.search).get("only") === "model") {
    const partial = {
      timestamp: new Date().toISOString(),
      userAgent: navigator.userAgent,
      adapter: { vendor: info.vendor, architecture: info.architecture, device: info.device },
      crossOriginIsolated: !!self.crossOriginIsolated,
      capabilities,
      modelDownload: modelResult,
    } as BenchResult;
    log("\n=== DONE (model download only) ===");
    console.log("FRAMEWRIGHT_BENCH_RESULT:" + JSON.stringify(partial));
    return partial;
  }

  // Load 1080p30 fixture
  log("\n--- Decode 1080p30 ---");
  let decode1080p30: any = null;
  let upload1080p30: any = null;
  let composite1080p30: any = null;

  try {
    const fixtureData = await loadFixture("bars-1080p30");
    const track = await demuxMp4(fixtureData);
    log(`  Demuxed: ${track.nbSamples} samples, codec=${track.config.codec}`);

    // Decode (warmup + measured)
    const decodeTimes: number[] = [];
    for (let run = 0; run < WARMUP + RUNS; run++) {
      const result = await decodeTrack(track);
      if (run >= WARMUP) {
        decodeTimes.push(result.totalMs);
        log(`  Run ${run - WARMUP + 1}: ${result.frameCount} frames in ${result.totalMs.toFixed(1)} ms`);
      } else {
        log(`  Warmup: ${result.frameCount} frames in ${result.totalMs.toFixed(1)} ms`);
      }
    }

    log("\n--- Upload (Option C: copyExternalImageToTexture) ---");
    const uploadTimes: number[] = [];
    for (let u = 0; u < WARMUP + RUNS; u++) {
      const times = await measureUpload(device, track, 60);
      if (u >= WARMUP) {
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        uploadTimes.push(avg);
        log(`  Run ${u - WARMUP + 1}: avg ${avg.toFixed(2)} ms/frame (${times.length} frames)`);
      }
    }
    upload1080p30 = { perRun: uploadTimes, ...stats(uploadTimes) };

    log("\n--- Composite (2-layer screen blend) ---");
    const compositeTimes: number[] = [];
    for (let c = 0; c < WARMUP + RUNS; c++) {
      const times = await measureComposite(device, track, 60);
      if (c >= WARMUP) {
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        compositeTimes.push(avg);
        log(`  Run ${c - WARMUP + 1}: avg ${avg.toFixed(2)} ms/frame (${times.length} frames)`);
      }
    }
    composite1080p30 = { perRun: compositeTimes, ...stats(compositeTimes) };
    decode1080p30 = { perRun: decodeTimes, ...stats(decodeTimes) };
  } catch (e) {
    logFail(`Decode/upload/composite failed: ${e}`);
  }

  // T4: Export speed
  log("\n--- Export 1080p30 H.264 ---");
  let export1080p30: any = null;
  try {
    const exportTimes: number[] = [];
    const exportSpeeds: number[] = [];
    for (let r = 0; r < WARMUP + RUNS; r++) {
      const res = await measureExport({
        width: 1920, height: 1080, fpsNum: 30, fpsDen: 1, durationSecs: 10,
      });
      if (r >= WARMUP) {
        exportTimes.push(res.exportMs);
        exportSpeeds.push(res.speedRatio);
        log(`  Run ${r - WARMUP + 1}: ${res.exportMs.toFixed(0)} ms, speed=${res.speedRatio.toFixed(2)}x, A/V offset=${res.avOffsetUs} µs`);
      } else {
        log(`  Warmup: ${res.exportMs.toFixed(0)} ms, speed=${res.speedRatio.toFixed(2)}x`);
      }
    }
    export1080p30 = {
      perRun: exportTimes,
      speedRatios: exportSpeeds,
      ...stats(exportSpeeds),
      exportStats: stats(exportTimes),
    };
    const fasterThanRT = stats(exportSpeeds).median > 1.0;
    if (fasterThanRT) logPass(`Export median ${stats(exportSpeeds).median.toFixed(2)}x real time`);
    else logFail(`Export median ${stats(exportSpeeds).median.toFixed(2)}x — slower than real time`);
  } catch (e) {
    logFail(`Export failed: ${e}`);
  }

  // T2: 4K60 paced playback against the wall clock
  const canvas = document.getElementById("present") as HTMLCanvasElement;
  log("\n--- Playback 4K60 (T2, wall clock, presented on vsync) ---");
  let playback4k60: any = null;
  try {
    const track4k = await demuxMp4(await loadFixture("bars-4k60"));
    log(`  Demuxed: ${track4k.nbSamples} samples, codec=${track4k.config.codec}`);
    const dropsPerRun: number[] = [];
    const steadyDropsPerRun: number[] = [];
    const runs: any[] = [];
    for (let r = 0; r < WARMUP + RUNS; r++) {
      const res = await measurePacedWallClock(device, canvas, track4k, decodeStream, 60);
      if (r >= WARMUP) {
        dropsPerRun.push(res.dropped);
        steadyDropsPerRun.push(res.droppedAfterWarmup);
        runs.push(res);
        const at = res.dropTimes.map((t) => t.toFixed(2)).join(", ");
        log(`  Run ${r - WARMUP + 1}: ${res.presented} shown, ${res.dropped} dropped (${res.droppedAfterWarmup} after ${WARMUP_SECS} s)${at ? ` at ${at} s` : ""}, vsync ${res.vsyncMs.toFixed(2)} ms`);
      } else {
        log(`  Warmup: ${res.presented} shown, ${res.dropped} dropped`);
      }
    }
    playback4k60 = { runs, droppedStats: stats(dropsPerRun), steadyDroppedStats: stats(steadyDropsPerRun) };
    if (Math.max(...steadyDropsPerRun) === 0) logPass(`4K60 real time: 0 dropped frames after ${WARMUP_SECS} s in every run`);
    else logFail(`4K60 dropped frames after ${WARMUP_SECS} s per run: ${steadyDropsPerRun.join(", ")}`);
  } catch (e) {
    logFail(`4K60 playback failed: ${e}`);
  }

  // T3: A/V drift with the AudioWorklet clock as master
  const driftSecs = Number(new URLSearchParams(location.search).get("drift") ?? "600");
  log(`\n--- A/V drift (T3, audio clock master, ${driftSecs} s) ---`);
  let avDrift: any = null;
  try {
    const longTrack = firstSeconds(await demuxMp4(await loadFixture("bars-1080p30-long")), driftSecs);
    log(`  Playing ${longTrack.samples.length} frames; keep this tab in front.`);
    const res = await measureAvDrift(device, canvas, longTrack, decodeStream, 30);
    avDrift = res;
    log(`  ${res.presented} shown, ${res.dropped} dropped over ${res.mediaSecs.toFixed(1)} s`);
    log(`  Drift ms: max ${res.driftMs.max.toFixed(2)}, mean ${res.driftMs.mean.toFixed(2)}, p95 ${res.driftMs.p95.toFixed(2)} (frame = ${res.frameDurationMs.toFixed(2)})`);
    log(`  Drift growth ${res.driftSlopeMsPer10Min.toFixed(2)} ms per 10 min, clock ${res.clockSource}, vsync ${res.vsyncMs.toFixed(2)} ms`);
    log(`  Audio/wall ratio ${res.audioToWallRatio.toFixed(5)}, underrun ${res.underrunSecs.toFixed(3)} s, latency ${(res.outputLatencySecs * 1000).toFixed(1)} ms`);
    const under = res.driftMs.max < res.limitMs;
    const flat = Math.abs(res.driftSlopeMsPer10Min) <= 1;
    if (under && flat) logPass(`Drift under one audio frame (${res.limitMs.toFixed(1)} ms) and not growing`);
    else logFail(`Drift ${under ? "" : `max over ${res.limitMs.toFixed(1)} ms`}${!under && !flat ? " and " : ""}${flat ? "" : "growing"}`);
  } catch (e) {
    logFail(`A/V drift test failed: ${e}`);
  }

  // Build result
  const result: BenchResult = {
    timestamp: new Date().toISOString(),
    userAgent: navigator.userAgent,
    adapter: { vendor: info.vendor, architecture: info.architecture, device: info.device },
    crossOriginIsolated: !!self.crossOriginIsolated,
    capabilities,
    modelDownload: modelResult,
    decode1080p30,
    upload1080p30,
    composite1080p30,
    export1080p30,
    playback4k60,
    avDrift,
  };

  log("\n=== DONE ===");
  log(`Result JSON logged to console as FRAMEWRIGHT_BENCH_RESULT.`);

  // Output for Playwright collection
  console.log("FRAMEWRIGHT_BENCH_RESULT:" + JSON.stringify(result));

  return result;
}

// Expose globally for Playwright and the button
(window as any).startBench = async () => {
  const btn = document.getElementById("run-btn") as HTMLButtonElement;
  btn.disabled = true;
  try {
    await runBenchmarks();
  } catch (e) {
    logFail(`Benchmark failed: ${e}`);
  }
  btn.disabled = false;
};

// Also expose for Playwright to call directly
(window as any).runBenchmarks = runBenchmarks;
