/**
 * Framewright P1 spike — capability probe and WASM thread test.
 *
 * This page runs under COOP: same-origin + COEP: require-corp
 * to enable SharedArrayBuffer and WASM threads.
 */

// --- Helpers ---

function setStatus(id: string, ok: boolean, text: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className = ok ? "pass" : "fail";
}

// --- Capability probe (JS side, before WASM loads) ---

interface CapabilityReport {
  cross_origin_isolated: boolean;
  shared_array_buffer: boolean;
  webgpu: boolean;
  webcodecs: boolean;
  gpu_adapter: string | null;
  gpu_adapter_vendor: number | null;
  gpu_adapter_device: number | null;
  wasm_loaded: boolean;
  wasm_capabilities: string | null;
  wasm_atomics: string | null;
  wasm_flicks_30fps: number | null;
  thread_workers: number;
  thread_results: number[];
}

const report: CapabilityReport = {
  cross_origin_isolated: false,
  shared_array_buffer: false,
  webgpu: false,
  webcodecs: false,
  gpu_adapter: null,
  gpu_adapter_vendor: null,
  gpu_adapter_device: null,
  wasm_loaded: false,
  wasm_capabilities: null,
  wasm_atomics: null,
  wasm_flicks_30fps: null,
  thread_workers: 0,
  thread_results: [],
};

function updateJson(): void {
  const el = document.getElementById("json-output");
  if (el) el.textContent = JSON.stringify(report, null, 2);
}

async function probeCapabilities(): Promise<void> {
  // 1. Cross-origin isolation
  report.cross_origin_isolated = !!self.crossOriginIsolated;
  setStatus("coi", report.cross_origin_isolated,
    report.cross_origin_isolated ? "✓ isolated" : "✗ not isolated");

  // 2. SharedArrayBuffer
  report.shared_array_buffer = typeof SharedArrayBuffer !== "undefined";
  setStatus("sab", report.shared_array_buffer,
    report.shared_array_buffer ? "✓ available" : "✗ unavailable");

  // 3. WebGPU
  report.webgpu = !!navigator.gpu;
  setStatus("webgpu", report.webgpu,
    report.webgpu ? "✓ available" : "✗ unavailable");

  // 4. WebCodecs
  report.webcodecs = typeof VideoDecoder !== "undefined";
  setStatus("webcodecs", report.webcodecs,
    report.webcodecs ? "✓ available" : "✗ unavailable");

  // 5. GPU adapter info
  if (navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter({
        powerPreference: "high-performance",
      });
      if (adapter) {
        const info = adapter.info;
        report.gpu_adapter = `${info.vendor} — ${info.architecture} — ${info.device}`;
        // Store numeric ids if available
        // Note: adapter.info properties vary by browser
        setStatus("gpu-adapter", true, report.gpu_adapter);
      } else {
        setStatus("gpu-adapter", false, "✗ no adapter");
      }
    } catch (e) {
      setStatus("gpu-adapter", false, `✗ ${e}`);
    }
  } else {
    setStatus("gpu-adapter", false, "✗ no WebGPU");
  }

  updateJson();
}

// --- WASM loading ---

async function loadWasm(): Promise<void> {
  const statusEl = document.getElementById("wasm-status");

  try {
    // The WASM module is built by wasm-pack and placed in pkg/.
    // During development, the path is relative to the spike app root.
    const wasm = await import("../../../crates/fw-wasm/pkg/fw_wasm.js");

    // --target web output must be instantiated before any export is called;
    // init runs wasm_entry() through wasm-bindgen(start).
    await wasm.default();
    report.wasm_loaded = true;

    // Test probe_capabilities from WASM
    report.wasm_capabilities = wasm.probe_capabilities();

    // Test atomics
    report.wasm_atomics = wasm.test_threads(4);

    // Test fw-core linkage: flicks per frame at 30 fps should be 23,520,000
    report.wasm_flicks_30fps = wasm.flicks_per_frame(30, 1);
    const flicks_ok = report.wasm_flicks_30fps === 23_520_000;

    if (statusEl) {
      statusEl.className = "pass";
      statusEl.textContent =
        `✓ WASM loaded | atomics: ${report.wasm_atomics} | ` +
        `flicks/frame@30fps: ${report.wasm_flicks_30fps} ${flicks_ok ? "✓" : "✗"}`;
    }
  } catch (e) {
    report.wasm_loaded = false;
    if (statusEl) {
      statusEl.className = "fail";
      statusEl.textContent = `✗ WASM load failed: ${e}`;
    }
  }

  updateJson();
}

// --- Thread test (Web Workers with SharedArrayBuffer) ---

async function testThreads(): Promise<void> {
  const statusEl = document.getElementById("thread-status");
  const threadCount = 4;

  if (!report.shared_array_buffer) {
    if (statusEl) {
      statusEl.className = "fail";
      statusEl.textContent = "✗ SharedArrayBuffer unavailable — cannot test threads";
    }
    return;
  }

  // Create a SharedArrayBuffer with one i32 counter per thread + a sum slot
  const sab = new SharedArrayBuffer(4 * (threadCount + 1));
  const view = new Int32Array(sab);

  // Each worker atomically increments its own slot and the shared sum
  const workerCode = `
    self.onmessage = function(e) {
      const { buffer, index, iterations } = e.data;
      const view = new Int32Array(buffer);
      for (let i = 0; i < iterations; i++) {
        Atomics.add(view, index, 1);
        Atomics.add(view, ${threadCount}, 1);  // shared sum slot
      }
      self.postMessage({ index, done: true });
    };
  `;
  const blob = new Blob([workerCode], { type: "application/javascript" });
  const url = URL.createObjectURL(blob);

  const iterations = 10_000;
  const workers: Worker[] = [];
  const promises: Promise<void>[] = [];

  for (let i = 0; i < threadCount; i++) {
    const w = new Worker(url);
    workers.push(w);
    promises.push(new Promise<void>((resolve) => {
      w.onmessage = () => resolve();
    }));
    w.postMessage({ buffer: sab, index: i, iterations });
  }

  await Promise.all(promises);

  // Clean up
  workers.forEach((w) => w.terminate());
  URL.revokeObjectURL(url);

  // Check results
  const results: number[] = [];
  for (let i = 0; i < threadCount; i++) {
    results.push(view[i]!);
  }
  const sum = view[threadCount]!;
  const expected = threadCount * iterations;
  const ok = sum === expected && results.every((r) => r === iterations);

  report.thread_workers = threadCount;
  report.thread_results = results;

  if (statusEl) {
    statusEl.className = ok ? "pass" : "fail";
    statusEl.textContent = ok
      ? `✓ ${threadCount} workers, ${iterations} atomic ops each, ` +
        `shared sum = ${sum} (expected ${expected})`
      : `✗ sum = ${sum}, expected ${expected}, per-worker: [${results.join(", ")}]`;
  }

  updateJson();
}

// --- Main ---

async function main(): Promise<void> {
  await probeCapabilities();
  await testThreads();
  await loadWasm();
  updateJson();

  // Print final report to console for Playwright / automation
  console.log("FRAMEWRIGHT_SPIKE_REPORT:" + JSON.stringify(report));
}

main().catch((e) => {
  console.error("Spike main failed:", e);
});
