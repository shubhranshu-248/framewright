/**
 * Voice clean-up: a gate that follows the background noise level and turns
 * the sound down by up to 18 dB when nothing louder than that is happening
 * (between words), so hum, hiss and room noise drop away without touching
 * speech. It runs in an AudioWorklet, in playback and in the offline export
 * mix alike, so both sound the same.
 */

import { DEESS_WORKLET } from "./deess";

/** Settings of the gate. */
export const CLEAN = {
  /** How far below the noise is pushed, as gain (-18 dB). */
  floorGain: 0.126,
  /** Opens this far above the measured noise (x2.5 is about +8 dB). */
  over: 2.5,
  /** Noise is never taken to be louder than this (-30 dBFS), so loud sound always passes. */
  maxNoise: 0.0316,
  /** Rumble cut corner, Hz (a high-pass filter in front of the gate). */
  rumbleHz: 80,
} as const;

/**
 * The gate's state for one stream. Self-contained (no outside names), so its
 * source text can also be loaded as the worklet.
 */
export class CleanGate {
  /** Smoothed power, and its square root (the level). */
  power = 0;
  env = 0;
  gain = 1;
  hold = 0;
  /** Quietest level seen in the current window and in the last four windows. */
  winMin = 1;
  mins: number[] = [];
  count = 0;
  /** Samples seen, until the level smoothing has settled. */
  warm = 0;
  readonly win: number;
  readonly holdN: number;
  readonly smooth: number;
  readonly open: number;
  readonly close: number;
  constructor(
    rate: number,
    readonly floorGain: number,
    readonly over: number,
    readonly maxNoise: number,
  ) {
    const k = (secs: number) => 1 - Math.exp(-1 / (secs * rate));
    this.smooth = k(0.02);
    this.open = k(0.004);
    this.close = k(0.12);
    this.win = Math.round(rate * 0.5);
    this.holdN = Math.round(rate * 0.1);
  }

  /** The measured noise level: the quietest half second of the last two seconds. */
  noise(): number {
    let m = this.winMin;
    for (const v of this.mins) m = Math.min(m, v);
    return Math.min(Math.max(m, 0.00001), this.maxNoise);
  }

  /** Gain for the next sample, whose loudest channel has absolute value `x`. */
  step(x: number): number {
    this.power += (x * x - this.power) * this.smooth;
    this.env = Math.sqrt(this.power);
    // The level needs ~50 ms to settle from silence before it can count as noise.
    if (this.warm < this.holdN / 2) this.warm++;
    else if (this.env < this.winMin) this.winMin = this.env;
    if (++this.count >= this.win) {
      if (this.mins.length === 4) this.mins.shift();
      this.mins.push(this.winMin);
      this.winMin = 1;
      this.count = 0;
    }
    const thr = this.noise() * this.over;
    let target: number;
    if (this.env >= thr) {
      target = 1;
      this.hold = this.holdN;
    } else if (this.hold > 0) {
      target = 1;
      this.hold--;
    } else {
      const r = this.env / thr;
      target = Math.max(this.floorGain, r * r * r * r);
    }
    this.gain += (target - this.gain) * (target > this.gain ? this.open : this.close);
    return this.gain;
  }
}

const WORKLET = `${DEESS_WORKLET}
const CleanGate = ${CleanGate.toString()};
registerProcessor("fw-clean", class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: "on", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" }]; }
  constructor() { super(); this.g = new CleanGate(sampleRate, ${CLEAN.floorGain}, ${CLEAN.over}, ${CLEAN.maxNoise}); }
  process(inputs, outputs, params) {
    const input = inputs[0], output = outputs[0];
    if (!input || input.length === 0) return true;
    const on = params.on[0] > 0.5;
    const n = input[0].length;
    for (let i = 0; i < n; i++) {
      let x = 0;
      for (let c = 0; c < input.length; c++) x = Math.max(x, Math.abs(input[c][i]));
      const g = this.g.step(x);
      for (let c = 0; c < output.length; c++) output[c][i] = (input[c] ?? input[0])[i] * (on ? g : 1);
    }
    return true;
  }
});
`;

const ready = new WeakMap<BaseAudioContext, Promise<boolean>>();
const loaded = new WeakSet<BaseAudioContext>();

/** Load the clean-up worklet into `ctx` (once). Resolves false where worklets are not available. */
export function loadClean(ctx: BaseAudioContext): Promise<boolean> {
  let p = ready.get(ctx);
  if (!p) {
    p = (async () => {
      if (!ctx.audioWorklet) return false;
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
      try {
        await ctx.audioWorklet.addModule(url);
        loaded.add(ctx);
        return true;
      } catch {
        return false;
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    ready.set(ctx, p);
  }
  return p;
}

/** A de-esser node for `ctx`, or null when the worklet is not loaded there. */
export function deEssNode(ctx: BaseAudioContext): AudioWorkletNode | null {
  if (!loaded.has(ctx)) return null;
  return new AudioWorkletNode(ctx, "fw-deess", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
}

/** A gate node for `ctx`, or null when the worklet is not loaded there. */
export function cleanNode(ctx: BaseAudioContext): AudioWorkletNode | null {
  if (!loaded.has(ctx)) return null;
  return new AudioWorkletNode(ctx, "fw-clean", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
}
