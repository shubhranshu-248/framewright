/**
 * A/V drift probe for the P1 spike.
 *
 * During playback, samples the audio clock (samplesPlayed) and the
 * currently displayed video frame at each vsync. Records the drift
 * over time and reports whether it stays within the GO threshold
 * (< 1 audio frame over 10 minutes).
 */

export interface DriftSample {
  /** Wall clock time since playback started, in seconds. */
  elapsedSecs: number;
  /** Audio position from samplesPlayed / sampleRate, in seconds. */
  audioSecs: number;
  /** Video frame index currently displayed. */
  videoFrame: number;
  /** Video position computed from frame index, in seconds. */
  videoSecs: number;
  /** Drift = videoSecs - audioSecs, in milliseconds. */
  driftMs: number;
}

export interface DriftReport {
  /** All samples collected. */
  samples: DriftSample[];
  /** Duration of the probe in seconds. */
  durationSecs: number;
  /** Maximum absolute drift in milliseconds. */
  maxDriftMs: number;
  /** Mean absolute drift in milliseconds. */
  meanDriftMs: number;
  /** P95 absolute drift in milliseconds. */
  p95DriftMs: number;
  /** Number of dropped frames (vsync where the frame wasn't ready). */
  droppedFrames: number;
  /** Frame duration in milliseconds (for the GO threshold). */
  frameDurationMs: number;
  /** Whether drift stayed within one frame (the GO/NO-GO threshold). */
  withinOneFrame: boolean;
}

export class DriftProbe {
  private samples: DriftSample[] = [];
  private startTime = 0;
  private running = false;
  private rafId = 0;
  private droppedFrames = 0;
  private lastVideoFrame = -1;

  private getSamplesPlayed: () => number;
  private getDisplayedFrame: () => number;
  private sampleRate: number;
  private fpsNum: number;
  private fpsDen: number;
  private outputLatencySecs: number;

  constructor(config: {
    getSamplesPlayed: () => number;
    getDisplayedFrame: () => number;
    sampleRate: number;
    fpsNum: number;
    fpsDen: number;
    outputLatencySecs: number;
  }) {
    this.getSamplesPlayed = config.getSamplesPlayed;
    this.getDisplayedFrame = config.getDisplayedFrame;
    this.sampleRate = config.sampleRate;
    this.fpsNum = config.fpsNum;
    this.fpsDen = config.fpsDen;
    this.outputLatencySecs = config.outputLatencySecs;
  }

  /** Start collecting drift samples at each vsync. */
  start(): void {
    this.samples = [];
    this.droppedFrames = 0;
    this.lastVideoFrame = -1;
    this.startTime = performance.now();
    this.running = true;
    this.tick();
  }

  /** Stop collecting. */
  stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  /** Generate the drift report. */
  report(): DriftReport {
    const frameDurationMs =
      (1000 * this.fpsDen) / this.fpsNum;

    const absDrifts = this.samples.map((s) => Math.abs(s.driftMs));
    absDrifts.sort((a, b) => a - b);

    const maxDriftMs = absDrifts.length > 0
      ? absDrifts[absDrifts.length - 1]!
      : 0;
    const meanDriftMs = absDrifts.length > 0
      ? absDrifts.reduce((a, b) => a + b, 0) / absDrifts.length
      : 0;
    const p95Idx = Math.min(
      Math.floor(absDrifts.length * 0.95),
      absDrifts.length - 1,
    );
    const p95DriftMs = absDrifts.length > 0 ? absDrifts[Math.max(0, p95Idx)]! : 0;

    const durationSecs = this.samples.length > 0
      ? this.samples[this.samples.length - 1]!.elapsedSecs
      : 0;

    return {
      samples: this.samples,
      durationSecs,
      maxDriftMs,
      meanDriftMs,
      p95DriftMs,
      droppedFrames: this.droppedFrames,
      frameDurationMs,
      withinOneFrame: maxDriftMs < frameDurationMs,
    };
  }

  private tick = (): void => {
    if (!this.running) return;

    const now = performance.now();
    const elapsedSecs = (now - this.startTime) / 1000;

    const samplesPlayed = this.getSamplesPlayed();
    const audioSecs =
      samplesPlayed / this.sampleRate - this.outputLatencySecs;

    const videoFrame = this.getDisplayedFrame();
    const videoSecs = (videoFrame * this.fpsDen) / this.fpsNum;

    const driftMs = (videoSecs - audioSecs) * 1000;

    // Detect dropped frames: same frame displayed for >1 frame duration
    if (videoFrame === this.lastVideoFrame && videoFrame > 0) {
      this.droppedFrames++;
    }
    this.lastVideoFrame = videoFrame;

    this.samples.push({
      elapsedSecs,
      audioSecs,
      videoFrame,
      videoSecs,
      driftMs,
    });

    this.rafId = requestAnimationFrame(this.tick);
  };
}
