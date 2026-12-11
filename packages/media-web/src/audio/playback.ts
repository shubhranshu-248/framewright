/**
 * Audio playback manager — sets up the AudioWorklet and SharedArrayBuffer.
 *
 * The worklet processor reads PCM from the ring buffer and publishes
 * `samplesPlayed` atomically. The engine reads this value each vsync
 * to pick the correct video frame (audio is the master clock).
 */

// Must match fw-audio/ring_buffer.rs and worklet-processor.js
const WRITE_INDEX = 0;
const READ_INDEX = 1;
const SAMPLES_PLAYED = 2;
const STATE = 3;
const DATA_START = 4;

const STATE_STOPPED = 0;
const STATE_PLAYING = 1;
const STATE_PAUSED = 2;

const DEFAULT_CAPACITY = 4096;

export interface AudioPlaybackConfig {
  /** Ring buffer capacity in stereo sample pairs (default: 4096). */
  capacity?: number;
  /** Number of channels (default: 2). */
  channels?: number;
  /** URL to the worklet processor JS file. */
  workletUrl: string;
}

export class AudioPlayback {
  private ctx: AudioContext;
  private workletNode: AudioWorkletNode | null = null;
  private sab: SharedArrayBuffer;
  private controlView: Int32Array;
  private dataView: Float32Array;
  private capacity: number;
  private channels: number;
  private ready = false;

  constructor(ctx: AudioContext, config: AudioPlaybackConfig) {
    this.ctx = ctx;
    this.capacity = config.capacity ?? DEFAULT_CAPACITY;
    this.channels = config.channels ?? 2;

    // Allocate SharedArrayBuffer
    const headerBytes = DATA_START * 4;
    const dataBytes = this.capacity * this.channels * 4; // f32
    this.sab = new SharedArrayBuffer(headerBytes + dataBytes);
    this.controlView = new Int32Array(this.sab, 0, DATA_START);
    this.dataView = new Float32Array(this.sab, headerBytes, this.capacity * this.channels);

    // Initialise state
    Atomics.store(this.controlView, WRITE_INDEX, 0);
    Atomics.store(this.controlView, READ_INDEX, 0);
    Atomics.store(this.controlView, SAMPLES_PLAYED, 0);
    Atomics.store(this.controlView, STATE, STATE_STOPPED);
  }

  /** Load the worklet module and connect. */
  async init(workletUrl: string): Promise<void> {
    await this.ctx.audioWorklet.addModule(workletUrl);

    this.workletNode = new AudioWorkletNode(this.ctx, "framewright-audio", {
      outputChannelCount: [this.channels],
      numberOfOutputs: 1,
    });

    // Send the SAB to the processor
    this.workletNode.port.postMessage({
      type: "init",
      sab: this.sab,
      capacity: this.capacity,
      channels: this.channels,
    });

    this.workletNode.connect(this.ctx.destination);
    this.ready = true;
  }

  /** Write decoded audio samples into the ring buffer. */
  writeSamples(samples: Float32Array): number {
    const writeIdx = Atomics.load(this.controlView, WRITE_INDEX);
    const readIdx = Atomics.load(this.controlView, READ_INDEX);

    // Available space
    let free: number;
    if (writeIdx >= readIdx) {
      free = this.capacity - (writeIdx - readIdx) - 1;
    } else {
      free = readIdx - writeIdx - 1;
    }

    const framesToWrite = Math.min(
      Math.floor(samples.length / this.channels),
      free,
    );

    if (framesToWrite === 0) return 0;

    // Write into the ring buffer
    for (let i = 0; i < framesToWrite; i++) {
      const bufIdx = ((writeIdx + i) % this.capacity) * this.channels;
      for (let ch = 0; ch < this.channels; ch++) {
        this.dataView[bufIdx + ch] = samples[i * this.channels + ch]!;
      }
    }

    // Advance write index
    const newWriteIdx = (writeIdx + framesToWrite) % this.capacity;
    Atomics.store(this.controlView, WRITE_INDEX, newWriteIdx);

    return framesToWrite;
  }

  /** The ring buffer, for a worker that feeds audio off the main thread. */
  get sharedBuffer(): SharedArrayBuffer {
    return this.sab;
  }

  get ringCapacity(): number {
    return this.capacity;
  }

  /** Start playback. */
  play(): void {
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    Atomics.store(this.controlView, STATE, STATE_PLAYING);
  }

  /** Pause playback. */
  pause(): void {
    Atomics.store(this.controlView, STATE, STATE_PAUSED);
  }

  /** Stop playback and reset. */
  stop(): void {
    Atomics.store(this.controlView, STATE, STATE_STOPPED);
    Atomics.store(this.controlView, WRITE_INDEX, 0);
    Atomics.store(this.controlView, READ_INDEX, 0);
    Atomics.store(this.controlView, SAMPLES_PLAYED, 0);
  }

  /** Read the current samples_played count (atomic). */
  get samplesPlayed(): number {
    return Atomics.load(this.controlView, SAMPLES_PLAYED);
  }

  /** Output latency reported by the AudioContext, in seconds. */
  get outputLatency(): number {
    // `outputLatency` is available in Chrome; fallback to baseLatency.
    return (
      (this.ctx as any).outputLatency ??
      this.ctx.baseLatency ??
      0
    );
  }

  /** Sample rate. */
  get sampleRate(): number {
    return this.ctx.sampleRate;
  }

  /** Whether the worklet is loaded and connected. */
  get isReady(): boolean {
    return this.ready;
  }

  /** Clean up. */
  destroy(): void {
    this.stop();
    this.workletNode?.disconnect();
    this.workletNode = null;
  }
}
