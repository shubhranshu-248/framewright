/**
 * De-esser: turns down only the top of the sound (above ~4.5 kHz) while a
 * sharp "s" or "sh" is happening, i.e. while that band is loud compared with
 * the whole sound. Everything else passes untouched: the split into low and
 * high bands adds back up exactly when nothing is turned down.
 */

/** Settings of the de-esser. */
export const DEESS = {
  /** Split between the kept and the tamed band, Hz. */
  splitHz: 4500,
  /** The high band counts as sibilant above this share of the whole level. */
  share: 0.45,
  /** Most it turns the high band down, as gain (-12 dB). */
  floorGain: 0.25,
  /** Quieter than this (-50 dBFS) is never treated. */
  minLevel: 0.00316,
} as const;

/**
 * The de-esser's state for one stream of up to two channels. Self-contained
 * (no outside names), so its source text can also be loaded as the worklet.
 */
export class DeEsser {
  low = [0, 0];
  low2 = [0, 0];
  highs = [0, 0];
  full = 0;
  side = 0;
  gain = 1;
  readonly a: number;
  readonly attack: number;
  readonly release: number;
  constructor(
    rate: number,
    splitHz: number,
    readonly share: number,
    readonly floorGain: number,
    readonly minLevel: number,
  ) {
    this.a = 1 - Math.exp((-2 * Math.PI * splitHz) / rate);
    const k = (secs: number) => 1 - Math.exp(-1 / (secs * rate));
    this.attack = k(0.001);
    this.release = k(0.06);
  }

  /**
   * One sample frame in place: `frame[c]` is channel c's sample. Returns the
   * gain the high band got.
   */
  step(frame: number[]): number {
    let hiPow = 0;
    let fullPow = 0;
    const highs = this.highs;
    for (let c = 0; c < frame.length; c++) {
      const x = frame[c]!;
      // Two one-pole low-passes in a row; the high band is whatever they take out.
      const lo1 = (this.low[c] ?? 0) + this.a * (x - (this.low[c] ?? 0));
      this.low[c] = lo1;
      const lo = (this.low2[c] ?? 0) + this.a * (lo1 - (this.low2[c] ?? 0));
      this.low2[c] = lo;
      const hi = x - lo;
      highs[c] = hi;
      hiPow = Math.max(hiPow, Math.abs(hi));
      fullPow = Math.max(fullPow, Math.abs(x));
    }
    const ks = hiPow > this.side ? this.attack : this.release;
    this.side += (hiPow - this.side) * ks;
    const kf = fullPow > this.full ? this.attack : this.release;
    this.full += (fullPow - this.full) * kf;
    let target = 1;
    if (this.full > this.minLevel && this.side > this.full * this.share) {
      target = Math.max(this.floorGain, (this.full * this.share) / this.side);
    }
    this.gain += (target - this.gain) * (target < this.gain ? this.attack : this.release);
    for (let c = 0; c < frame.length; c++) frame[c] = frame[c]! - highs[c]! * (1 - this.gain);
    return this.gain;
  }
}

/** Run `samples` (one or two channels, changed in place) through a fresh de-esser. */
export function deEss(samples: Float32Array[], rate: number): void {
  const d = new DeEsser(rate, DEESS.splitHz, DEESS.share, DEESS.floorGain, DEESS.minLevel);
  const frame = samples.map(() => 0);
  const n = samples[0]?.length ?? 0;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < samples.length; c++) frame[c] = samples[c]![i]!;
    d.step(frame);
    for (let c = 0; c < samples.length; c++) samples[c]![i] = frame[c]!;
  }
}

/** Worklet source that registers "fw-deess". */
export const DEESS_WORKLET = `
const DeEsser = ${DeEsser.toString()};
registerProcessor("fw-deess", class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: "on", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" }]; }
  constructor() { super(); this.d = new DeEsser(sampleRate, ${DEESS.splitHz}, ${DEESS.share}, ${DEESS.floorGain}, ${DEESS.minLevel}); this.f = [0, 0]; }
  process(inputs, outputs, params) {
    const input = inputs[0], output = outputs[0];
    if (!input || input.length === 0) return true;
    const on = params.on[0] > 0.5;
    const n = input[0].length;
    const f = this.f;
    f.length = output.length;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < output.length; c++) f[c] = (input[c] ?? input[0])[i];
      if (on) this.d.step(f);
      for (let c = 0; c < output.length; c++) output[c][i] = f[c];
    }
    return true;
  }
});
`;

/**
 * A room for the reverb: decaying stereo noise (the same every time, so
 * playback and export match), `secs` long.
 */
export function roomImpulse(rate: number, secs = 1.6): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const n = Math.max(1, Math.round(rate * secs));
  const pre = Math.round(rate * 0.015);
  let seed = 0x2f6e2b1;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000 - 0.5;
  };
  const out: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [new Float32Array(n), new Float32Array(n)];
  for (const ch of out) {
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / rate;
      // Darker as it decays: a one-pole low-pass that closes over time.
      const a = 0.6 * Math.exp(-t * 1.5) + 0.1;
      lp += a * (rand() - lp);
      ch[i] = lp * Math.exp(-t * 4);
    }
  }
  return out;
}

/** How loud the reverb is mixed in when on. */
export const REVERB_WET = 0.22;

/** Highest level the limiter lets through: -1 dBFS. */
export const LIMIT_CEILING = 0.891;

/**
 * The limiter's last stage: a curve that is a straight line up to `knee`
 * and then bends smoothly towards the ceiling, which it never passes (the
 * compressor in front of it does most of the work; this catches the fast
 * peaks it lets through). Anything beyond ±1 maps to the curve's ends.
 */
export function limiterCurve(n = 4097, knee = 0.7, ceiling = LIMIT_CEILING): Float32Array<ArrayBuffer> {
  const out = new Float32Array(n);
  const room = ceiling - knee;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + room * Math.tanh((a - knee) / room);
    out[i] = Math.sign(x) * y;
  }
  return out;
}
