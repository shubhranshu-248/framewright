/**
 * Golden-frame test harness.
 *
 * Renders chosen frames of test projects and compares them to reference
 * PNG images using SSIM and PSNR. This is the acceptance gate for
 * anything that draws pixels.
 *
 * Usage (from Playwright or CLI):
 *   1. The engine renders a frame to an offscreen canvas.
 *   2. This harness reads the canvas pixels and compares to a reference.
 *   3. If the reference doesn't exist, it is created (first run).
 *   4. If the comparison fails, the actual and diff images are saved.
 *
 * Thresholds (per backend — software WebGPU in CI may differ slightly
 * from hardware):
 *   - SSIM >= 0.99 (structural similarity)
 *   - PSNR >= 40 dB (peak signal-to-noise ratio)
 *
 * References live in tests/golden/references/ and are committed.
 * Actual and diff images go to tests/golden/actual/ and tests/golden/diff/
 * (gitignored).
 */

/** Comparison result for one frame. */
export interface GoldenResult {
  /** Name of the test (e.g. "blend_screen_1080p_frame0"). */
  name: string;
  /** Whether the comparison passed all thresholds. */
  passed: boolean;
  /** SSIM value (1.0 = identical). */
  ssim: number;
  /** PSNR in dB (Infinity = identical). */
  psnr: number;
  /** Path to the reference image. */
  referencePath: string;
  /** Path to the actual image (written on failure). */
  actualPath: string | null;
  /** Path to the diff image (written on failure). */
  diffPath: string | null;
  /** Whether a new reference was created (first run). */
  newReference: boolean;
}

/** Thresholds for golden-frame comparison. */
export interface GoldenThresholds {
  /** Minimum SSIM (default: 0.99). */
  minSsim: number;
  /** Minimum PSNR in dB (default: 40). */
  minPsnr: number;
}

const DEFAULT_THRESHOLDS: GoldenThresholds = {
  minSsim: 0.99,
  minPsnr: 40,
};

/**
 * Compare two RGBA pixel buffers.
 *
 * Returns SSIM and PSNR. Both images must have the same dimensions.
 */
export function compareFrames(
  actual: Uint8ClampedArray,
  reference: Uint8ClampedArray,
  width: number,
  height: number,
): { ssim: number; psnr: number; diffPixels: Uint8ClampedArray } {
  if (actual.length !== reference.length) {
    throw new Error(
      `Buffer size mismatch: actual=${actual.length}, reference=${reference.length}`,
    );
  }

  const pixelCount = width * height;
  let mse = 0;
  const diff = new Uint8ClampedArray(actual.length);

  // Per-pixel MSE and diff image
  for (let i = 0; i < pixelCount; i++) {
    const baseIdx = i * 4;
    let pixelError = 0;

    for (let c = 0; c < 3; c++) {
      // Compare RGB channels (skip alpha)
      const a = actual[baseIdx + c]!;
      const r = reference[baseIdx + c]!;
      const d = a - r;
      pixelError += d * d;

      // Diff image: amplify the difference for visibility
      diff[baseIdx + c] = Math.min(255, Math.abs(d) * 10);
    }
    diff[baseIdx + 3] = 255; // Alpha

    mse += pixelError / 3; // Average over RGB
  }

  mse /= pixelCount;

  // PSNR
  const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);

  // SSIM (simplified: luminance-only, full-image, not windowed)
  // For the spike this is sufficient; a proper windowed SSIM can be
  // added in P2 if needed.
  const ssim = computeSsimLuminance(actual, reference, width, height);

  return { ssim, psnr, diffPixels: diff };
}

/**
 * Simplified SSIM on the luminance channel.
 *
 * Uses the full image as one window (adequate for golden-frame tests
 * where we expect near-identical images). Constants from the original
 * SSIM paper (Wang et al. 2004).
 */
function computeSsimLuminance(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  height: number,
): number {
  const n = width * height;
  const L = 255; // Dynamic range
  const k1 = 0.01;
  const k2 = 0.03;
  const c1 = (k1 * L) ** 2;
  const c2 = (k2 * L) ** 2;

  let sumA = 0;
  let sumB = 0;
  let sumA2 = 0;
  let sumB2 = 0;
  let sumAB = 0;

  for (let i = 0; i < n; i++) {
    const baseIdx = i * 4;
    // Luminance: 0.299R + 0.587G + 0.114B
    const la = 0.299 * a[baseIdx]! + 0.587 * a[baseIdx + 1]! + 0.114 * a[baseIdx + 2]!;
    const lb = 0.299 * b[baseIdx]! + 0.587 * b[baseIdx + 1]! + 0.114 * b[baseIdx + 2]!;

    sumA += la;
    sumB += lb;
    sumA2 += la * la;
    sumB2 += lb * lb;
    sumAB += la * lb;
  }

  const muA = sumA / n;
  const muB = sumB / n;
  const sigmaA2 = sumA2 / n - muA * muA;
  const sigmaB2 = sumB2 / n - muB * muB;
  const sigmaAB = sumAB / n - muA * muB;

  const numerator = (2 * muA * muB + c1) * (2 * sigmaAB + c2);
  const denominator = (muA * muA + muB * muB + c1) * (sigmaA2 + sigmaB2 + c2);

  return numerator / denominator;
}

/**
 * Run a golden-frame comparison.
 *
 * In a browser context (Playwright), `actualPixels` comes from
 * `canvas.getContext('2d').getImageData()`. In Node (CI with software
 * WebGPU), it comes from the headless render.
 */
export function goldenCompare(
  name: string,
  actualPixels: Uint8ClampedArray,
  referencePixels: Uint8ClampedArray | null,
  width: number,
  height: number,
  thresholds: GoldenThresholds = DEFAULT_THRESHOLDS,
): GoldenResult {
  // If no reference exists, this is a first run — save the actual as reference.
  if (referencePixels === null) {
    return {
      name,
      passed: true,
      ssim: 1.0,
      psnr: Infinity,
      referencePath: `tests/golden/references/${name}.png`,
      actualPath: null,
      diffPath: null,
      newReference: true,
    };
  }

  const { ssim, psnr } = compareFrames(
    actualPixels,
    referencePixels,
    width,
    height,
  );

  const passed = ssim >= thresholds.minSsim && psnr >= thresholds.minPsnr;

  return {
    name,
    passed,
    ssim,
    psnr,
    referencePath: `tests/golden/references/${name}.png`,
    actualPath: passed ? null : `tests/golden/actual/${name}.png`,
    diffPath: passed ? null : `tests/golden/diff/${name}.png`,
    newReference: false,
  };
}
