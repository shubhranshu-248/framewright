/**
 * Framewright AudioWorklet processor.
 *
 * Runs in the audio rendering thread. Reads PCM samples from a
 * SharedArrayBuffer ring buffer and outputs them. Publishes
 * `samplesPlayed` atomically for the engine to read as the master clock.
 *
 * This file is registered as an AudioWorkletProcessor and must be
 * loaded with `audioWorklet.addModule()`.
 */

// SharedArrayBuffer layout (matches fw-audio/ring_buffer.rs):
const WRITE_INDEX = 0;
const READ_INDEX = 1;
const SAMPLES_PLAYED = 2;
const STATE = 3;
const DATA_START = 4;

const STATE_STOPPED = 0;
const STATE_PLAYING = 1;
// const STATE_PAUSED = 2;

class FramewrightAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    /** @type {SharedArrayBuffer | null} */
    this._sab = null;
    /** @type {Int32Array | null} */
    this._controlView = null;
    /** @type {Float32Array | null} */
    this._dataView = null;
    this._capacity = 0;
    this._channels = 2;

    this.port.onmessage = (e) => {
      if (e.data.type === "init") {
        this._sab = e.data.sab;
        this._capacity = e.data.capacity;
        this._channels = e.data.channels || 2;
        this._controlView = new Int32Array(this._sab, 0, DATA_START);
        this._dataView = new Float32Array(
          this._sab,
          DATA_START * 4,
          this._capacity * this._channels,
        );
      }
    };
  }

  process(_inputs, outputs, _parameters) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    if (!this._controlView || !this._dataView) {
      // Not initialised yet — output silence.
      return true;
    }

    const state = Atomics.load(this._controlView, STATE);
    if (state === STATE_STOPPED) {
      // Output silence.
      return true;
    }

    const framesNeeded = output[0].length; // 128 frames typically
    const channels = Math.min(this._channels, output.length);

    const writeIdx = Atomics.load(this._controlView, WRITE_INDEX);
    let readIdx = Atomics.load(this._controlView, READ_INDEX);

    // How many sample-pairs are available?
    let available;
    if (writeIdx >= readIdx) {
      available = writeIdx - readIdx;
    } else {
      available = this._capacity - readIdx + writeIdx;
    }

    const toRead = Math.min(framesNeeded, available);

    // Read samples from the ring buffer into the output.
    for (let i = 0; i < toRead; i++) {
      const bufIdx = ((readIdx + i) % this._capacity) * this._channels;
      for (let ch = 0; ch < channels; ch++) {
        output[ch][i] = this._dataView[bufIdx + ch];
      }
    }

    // Fill remaining frames with silence (underrun).
    for (let i = toRead; i < framesNeeded; i++) {
      for (let ch = 0; ch < channels; ch++) {
        output[ch][i] = 0;
      }
    }

    // Advance read index.
    const newReadIdx = (readIdx + toRead) % this._capacity;
    Atomics.store(this._controlView, READ_INDEX, newReadIdx);

    // Update samples_played (monotonically increasing total).
    if (state === STATE_PLAYING) {
      Atomics.add(this._controlView, SAMPLES_PLAYED, toRead);
    }

    return true;
  }
}

registerProcessor("framewright-audio", FramewrightAudioProcessor);
