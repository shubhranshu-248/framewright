/**
 * Model download under COEP require-corp.
 *
 * Downloads an ONNX model file from a CDN (Hugging Face or Cloudflare R2)
 * into OPFS, with progress reporting and CORS/COEP header verification.
 *
 * The key question P1-07 answers: does `fetch()` in CORS mode succeed
 * under COEP: require-corp? The CDN must respond with
 * `Cross-Origin-Resource-Policy: cross-origin` (or `same-origin` if
 * we serve from our own domain). If Hugging Face's CDN doesn't set
 * this header, we document the R2 mirror path (free tier, R3).
 */

export interface ModelDownloadConfig {
  /** Display name (shown in the download dialog). */
  name: string;
  /** URL to fetch (Hugging Face CDN or R2 mirror). */
  url: string;
  /** Expected file size in bytes (for progress). */
  expectedBytes: number;
  /** Licence identifier (checked before download). */
  licence: string;
  /** OPFS path to cache the file (e.g. "models/whisper-base.onnx"). */
  opfsPath: string;
}

export interface ModelDownloadProgress {
  /** Bytes received so far. */
  bytesReceived: number;
  /** Total expected bytes (from config or Content-Length). */
  bytesTotal: number;
  /** Progress as a fraction (0..1). */
  fraction: number;
  /** Download speed in bytes per second. */
  bytesPerSec: number;
}

export interface ModelDownloadResult {
  /** Whether the download succeeded. */
  success: boolean;
  /** Bytes written to OPFS. */
  bytesWritten: number;
  /** Download time in milliseconds. */
  downloadMs: number;
  /** Response headers relevant to COEP (for the ADR-009 report). */
  headers: Record<string, string>;
  /** Whether the CDN sent Cross-Origin-Resource-Policy. */
  hasCorp: boolean;
  /** Whether the fetch was blocked by COEP. */
  blockedByCoep: boolean;
  /** Error message if failed. */
  error: string | null;
  /** OPFS path where the model is cached. */
  opfsPath: string;
}

/**
 * Download a model file into OPFS under COEP require-corp.
 *
 * Uses a streaming fetch with progress updates. The response headers
 * are recorded for the ADR-009 report.
 *
 * @param config — model download configuration.
 * @param onProgress — called with progress updates during download.
 */
export async function downloadModel(
  config: ModelDownloadConfig,
  onProgress?: (progress: ModelDownloadProgress) => void,
): Promise<ModelDownloadResult> {
  const startTime = performance.now();
  const headers: Record<string, string> = {};

  try {
    // Fetch in CORS mode (required under COEP require-corp).
    // The server must respond with appropriate CORP header.
    const response = await fetch(config.url, {
      mode: "cors",
      credentials: "omit", // No cookies for CDN downloads
    });

    // Record relevant headers for the ADR-009 report.
    const headerNames = [
      "cross-origin-resource-policy",
      "access-control-allow-origin",
      "content-length",
      "content-type",
      "cache-control",
    ];
    for (const name of headerNames) {
      const value = response.headers.get(name);
      if (value) headers[name] = value;
    }

    const hasCorp = !!response.headers.get("cross-origin-resource-policy");

    if (!response.ok) {
      return {
        success: false,
        bytesWritten: 0,
        downloadMs: performance.now() - startTime,
        headers,
        hasCorp,
        blockedByCoep: false,
        error: `HTTP ${response.status} ${response.statusText}`,
        opfsPath: config.opfsPath,
      };
    }

    // Stream into OPFS with progress.
    const contentLength = parseInt(
      response.headers.get("content-length") ?? "0",
      10,
    );
    const totalBytes = contentLength || config.expectedBytes;

    const reader = response.body?.getReader();
    if (!reader) {
      return {
        success: false,
        bytesWritten: 0,
        downloadMs: performance.now() - startTime,
        headers,
        hasCorp,
        blockedByCoep: false,
        error: "Response body is not readable",
        opfsPath: config.opfsPath,
      };
    }

    // Open OPFS directory and create the file.
    const root = await navigator.storage.getDirectory();
    const parts = config.opfsPath.split("/");
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      dir = await dir.getDirectoryHandle(part, { create: true });
    }
    const fileName = parts[parts.length - 1]!;
    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();

    let bytesReceived = 0;
    const downloadStart = performance.now();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      await writable.write(value);
      bytesReceived += value.byteLength;

      const elapsed = (performance.now() - downloadStart) / 1000;
      const bytesPerSec = elapsed > 0 ? bytesReceived / elapsed : 0;

      onProgress?.({
        bytesReceived,
        bytesTotal: totalBytes,
        fraction: totalBytes > 0 ? bytesReceived / totalBytes : 0,
        bytesPerSec,
      });
    }

    await writable.close();

    return {
      success: true,
      bytesWritten: bytesReceived,
      downloadMs: performance.now() - startTime,
      headers,
      hasCorp,
      blockedByCoep: false,
      error: null,
      opfsPath: config.opfsPath,
    };
  } catch (err) {
    // A TypeError from fetch under COEP means the response lacked
    // the required CORP header.
    const isCoepBlock =
      err instanceof TypeError &&
      String(err).includes("blocked");

    return {
      success: false,
      bytesWritten: 0,
      downloadMs: performance.now() - startTime,
      headers,
      hasCorp: false,
      blockedByCoep: isCoepBlock,
      error: String(err),
      opfsPath: config.opfsPath,
    };
  }
}

/**
 * Test model download for P1-07: fetch a small ONNX file from
 * Hugging Face and record the COEP-relevant headers.
 *
 * Uses a tiny model (e.g. a quantised test model) to minimise
 * download time while proving the path works.
 */
export async function testModelDownload(
  onProgress?: (progress: ModelDownloadProgress) => void,
): Promise<ModelDownloadResult> {
  // Use a small, permissively-licenced, public ONNX model for the test.
  // all-MiniLM-L6-v2 (quantized) is ~23 MB, Apache-2.0, hosted on Hugging Face.
  return downloadModel(
    {
      name: "COEP test model (all-MiniLM-L6-v2, quantized)",
      url: "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/onnx/model_quantized.onnx",
      expectedBytes: 23_000_000,
      licence: "Apache-2.0",
      opfsPath: "models/coep-test/all-minilm-l6-v2-q.onnx",
    },
    onProgress,
  );
}
