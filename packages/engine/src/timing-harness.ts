/**
 * Timing harness for frame-upload and render benchmarks.
 *
 * Records per-frame timing data, computes statistics (median, p5, p95),
 * and exports results as JSON for the benchmark report (PHASE-01-DONE.md).
 *
 * Uses GPU timestamp queries when available; falls back to
 * `performance.now()` around the operation.
 */

/** A single timing measurement. */
export interface TimingRecord {
  /** Frame index (0-based). */
  frame: number;
  /** Upload time in milliseconds (VideoFrame → GPU texture). */
  uploadMs: number;
  /** Colour-conversion shader time in milliseconds. */
  convertMs: number;
  /** Composite time in milliseconds (render graph dispatch). */
  compositeMs: number;
  /** Total frame time in milliseconds (end-to-end). */
  totalMs: number;
  /** Which upload path was used. */
  path: "copy" | "external_texture";
}

/** Summary statistics for a set of timing records. */
export interface TimingSummary {
  count: number;
  metric: string;
  unit: "ms";
  median: number;
  p5: number;
  p95: number;
  min: number;
  max: number;
  mean: number;
}

/** Full benchmark result for export to JSON. */
export interface BenchmarkResult {
  /** Timestamp of the run. */
  timestamp: string;
  /** GPU adapter info. */
  adapter: {
    vendor: string;
    architecture: string;
    device: string;
    description: string;
  };
  /** Browser user agent. */
  userAgent: string;
  /** Fixture used. */
  fixture: string;
  /** Resolution. */
  width: number;
  height: number;
  /** Frame rate as num/den. */
  fpsNum: number;
  fpsDen: number;
  /** Number of warm-up runs (discarded). */
  warmupRuns: number;
  /** Number of measured runs. */
  measuredRuns: number;
  /** Per-frame records (measured runs only). */
  records: TimingRecord[];
  /** Summaries per metric. */
  summaries: {
    upload: TimingSummary;
    convert: TimingSummary;
    composite: TimingSummary;
    total: TimingSummary;
  };
}

/**
 * Collects timing data from frame-upload and render operations.
 */
export class TimingHarness {
  private records: TimingRecord[] = [];
  private warmupCount: number;
  private isWarmup = true;
  private framesSeen = 0;

  /**
   * @param warmupFrames — number of initial frames to discard (default: 1 run).
   */
  constructor(warmupFrames = 300) {
    this.warmupCount = warmupFrames;
  }

  /** Record one frame's timing. */
  record(rec: TimingRecord): void {
    this.framesSeen++;
    if (this.framesSeen <= this.warmupCount) {
      return; // Discard warm-up
    }
    this.isWarmup = false;
    this.records.push(rec);
  }

  /** Whether we're still in the warm-up phase. */
  get inWarmup(): boolean {
    return this.isWarmup;
  }

  /** Number of measured records collected so far. */
  get count(): number {
    return this.records.length;
  }

  /** Get all measured records. */
  getRecords(): readonly TimingRecord[] {
    return this.records;
  }

  /** Compute summary statistics for a given metric. */
  summarize(metric: keyof Pick<TimingRecord, "uploadMs" | "convertMs" | "compositeMs" | "totalMs">): TimingSummary {
    const values = this.records.map((r) => r[metric]).sort((a, b) => a - b);
    const n = values.length;

    if (n === 0) {
      return {
        count: 0,
        metric,
        unit: "ms",
        median: 0,
        p5: 0,
        p95: 0,
        min: 0,
        max: 0,
        mean: 0,
      };
    }

    return {
      count: n,
      metric,
      unit: "ms",
      median: percentile(values, 50),
      p5: percentile(values, 5),
      p95: percentile(values, 95),
      min: values[0]!,
      max: values[n - 1]!,
      mean: values.reduce((a, b) => a + b, 0) / n,
    };
  }

  /** Export the full benchmark result as JSON. */
  exportResult(meta: {
    adapter: BenchmarkResult["adapter"];
    fixture: string;
    width: number;
    height: number;
    fpsNum: number;
    fpsDen: number;
    warmupRuns: number;
    measuredRuns: number;
  }): BenchmarkResult {
    return {
      timestamp: new Date().toISOString(),
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
      ...meta,
      records: [...this.records],
      summaries: {
        upload: this.summarize("uploadMs"),
        convert: this.summarize("convertMs"),
        composite: this.summarize("compositeMs"),
        total: this.summarize("totalMs"),
      },
    };
  }

  /** Reset all records. */
  reset(warmupFrames?: number): void {
    this.records = [];
    this.framesSeen = 0;
    this.isWarmup = true;
    if (warmupFrames !== undefined) {
      this.warmupCount = warmupFrames;
    }
  }
}

/** Compute the p-th percentile of a sorted array. */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;

  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const frac = idx - lo;

  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! * (1 - frac) + sorted[hi]! * frac;
}
