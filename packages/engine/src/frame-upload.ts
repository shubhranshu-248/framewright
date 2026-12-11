/**
 * Frame upload: getting decoded VideoFrames onto the GPU.
 *
 * Two paths (ADR-003):
 *
 * **Option C** (copy): `copyExternalImageToTexture` copies the VideoFrame
 * into a wgpu-managed texture. One GPU copy per frame. Always works.
 *
 * **Option B** (external texture): `importExternalTexture` on the same
 * GPUDevice that wgpu uses. Zero-copy when the browser keeps the frame
 * in GPU memory. Requires the browser to support external textures and
 * the wgpu device to be accessible from TypeScript.
 *
 * Both paths then run the colour-conversion shader (in Rust/WGSL) to
 * produce an rgba16float texture in linear light.
 *
 * This module is the TypeScript side — it handles the browser APIs.
 * The Rust side (fw-render/frame_upload.rs) handles the shader and
 * texture management.
 */

export type UploadPath = "copy" | "external_texture";

export interface UploadResult {
  /** Which path was used. */
  path: UploadPath;
  /** Time for the upload step in milliseconds. */
  uploadMs: number;
  /** Time for the colour-conversion pass in milliseconds. */
  convertMs: number;
  /** Total time (upload + convert) in milliseconds. */
  totalMs: number;
  /** Width of the uploaded frame. */
  width: number;
  /** Height of the uploaded frame. */
  height: number;
}

/**
 * Handles uploading VideoFrames to the GPU for both ADR-003 paths.
 *
 * Usage:
 * ```ts
 * const uploader = new FrameUploader(device);
 * // For each decoded frame:
 * const result = await uploader.uploadCopy(frame, colorSpace);
 * // or:
 * const result = await uploader.uploadExternal(frame, colorSpace);
 * frame.close();
 * ```
 */
export class FrameUploader {
  private device: GPUDevice;
  private stagingTexture: GPUTexture | null = null;
  private currentWidth = 0;
  private currentHeight = 0;

  constructor(device: GPUDevice) {
    this.device = device;
  }

  /**
   * Option C: copy the VideoFrame into a GPU texture using
   * `copyExternalImageToTexture`.
   */
  async uploadCopy(
    frame: VideoFrame,
    _colorSpace: "bt709-limited" | "bt709-full" | "bt2020-pq" = "bt709-limited",
  ): Promise<UploadResult> {
    const width = frame.displayWidth;
    const height = frame.displayHeight;
    const t0 = performance.now();

    // Ensure staging texture is the right size
    this.ensureStagingTexture(width, height);

    // Copy VideoFrame into the staging texture
    this.device.queue.copyExternalImageToTexture(
      { source: frame },
      {
        texture: this.stagingTexture!,
        // The browser handles YUV→RGB and limited→full conversion.
        // For HDR (BT.2020 PQ), the browser delivers PQ-encoded values.
        colorSpace: "srgb",
        premultipliedAlpha: false,
      },
      { width, height },
    );

    const uploadMs = performance.now() - t0;

    // The colour-conversion pass (sRGB→linear or PQ→linear) runs
    // in the Rust render pipeline. Here we just did the upload.
    // The harness measures the full round-trip including the shader.

    return {
      path: "copy",
      uploadMs,
      convertMs: 0, // Measured by the Rust pipeline
      totalMs: uploadMs,
      width,
      height,
    };
  }

  /**
   * Option B: import the VideoFrame as an external texture using
   * `importExternalTexture`.
   *
   * This is zero-copy when the browser keeps the decoded frame in
   * GPU memory. The external texture is valid only for the current
   * task / requestAnimationFrame — it must be used immediately.
   */
  async uploadExternal(
    frame: VideoFrame,
    _colorSpace: "bt709-limited" | "bt709-full" | "bt2020-pq" = "bt709-limited",
  ): Promise<UploadResult & { externalTexture: GPUExternalTexture }> {
    const width = frame.displayWidth;
    const height = frame.displayHeight;
    const t0 = performance.now();

    // importExternalTexture creates a GPUExternalTexture from a VideoFrame.
    // The browser may keep this in GPU memory (zero-copy) or copy it.
    const externalTexture = this.device.importExternalTexture({
      source: frame,
    });

    const uploadMs = performance.now() - t0;

    return {
      path: "external_texture",
      uploadMs,
      convertMs: 0,
      totalMs: uploadMs,
      width,
      height,
      externalTexture,
    };
  }

  /**
   * Check if importExternalTexture is available on this device.
   */
  static isExternalTextureSupported(device: GPUDevice): boolean {
    return typeof device.importExternalTexture === "function";
  }

  /**
   * Run both paths on the same frame and compare timing.
   * The frame must not be closed between calls.
   */
  async benchmark(
    frame: VideoFrame,
    colorSpace: "bt709-limited" | "bt709-full" | "bt2020-pq" = "bt709-limited",
  ): Promise<{ copy: UploadResult; external: UploadResult | null }> {
    const copyResult = await this.uploadCopy(frame, colorSpace);

    let externalResult: UploadResult | null = null;
    if (FrameUploader.isExternalTextureSupported(this.device)) {
      try {
        const { externalTexture: _, ...result } = await this.uploadExternal(
          frame,
          colorSpace,
        );
        externalResult = result;
      } catch (e) {
        console.warn("importExternalTexture failed:", e);
      }
    }

    return { copy: copyResult, external: externalResult };
  }

  private ensureStagingTexture(width: number, height: number): void {
    if (this.currentWidth === width && this.currentHeight === height) {
      return;
    }

    this.stagingTexture?.destroy();
    this.stagingTexture = this.device.createTexture({
      label: "frame_staging",
      size: { width, height, depthOrArrayLayers: 1 },
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });

    this.currentWidth = width;
    this.currentHeight = height;
  }

  destroy(): void {
    this.stagingTexture?.destroy();
    this.stagingTexture = null;
  }
}
