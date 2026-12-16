import { Biquad, noiseSource, normalise } from "./sfx";

/**
 * Background music made by the app itself (no samples, no licences): chords,
 * bass and drums synthesised in a few styles, at any length, ending on a held
 * last chord. The same style, length and variation always give the same
 * track, so a project can be remade exactly.
 */

type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

interface Recipe {
  bpm: number;
  /** One chord per bar, MIDI notes, lowest first; the bass plays the lowest an octave down. */
  chords: readonly (readonly number[])[];
  keys: "piano" | "pluck" | "pad";
  drums: "lofi" | "pop" | "epic" | "none";
  /** Shuffle of the off-beat eighths (0 straight .. 0.33 full swing). */
  swing: number;
  crackle?: boolean;
}

export interface MusicStyle {
  id: string;
  name: string;
  hint: string;
  recipe: Recipe;
}

export const MUSIC_STYLES: readonly MusicStyle[] = [
  {
    id: "lofi",
    name: "Lo-fi",
    hint: "Laid-back keys and soft drums with a little vinyl hiss, for vlogs and study videos",
    recipe: { bpm: 78, chords: [[50, 53, 57, 60, 64], [43, 53, 57, 59, 64], [48, 52, 55, 59, 62], [45, 48, 52, 55, 59]], keys: "piano", drums: "lofi", swing: 0.18, crackle: true },
  },
  {
    id: "upbeat",
    name: "Upbeat",
    hint: "Bright plucks and a four-on-the-floor beat, for promos, reels and montages",
    recipe: { bpm: 118, chords: [[48, 55, 60, 64], [43, 55, 59, 62], [45, 57, 60, 64], [41, 57, 60, 65]], keys: "pluck", drums: "pop", swing: 0 },
  },
  {
    id: "ambient",
    name: "Ambient",
    hint: "Slow, soft pads with no drums, under voice-overs and tutorials",
    recipe: { bpm: 64, chords: [[48, 55, 59, 64], [41, 57, 60, 64], [45, 55, 60, 64], [43, 55, 62, 67]], keys: "pad", drums: "none", swing: 0 },
  },
  {
    id: "cinematic",
    name: "Cinematic",
    hint: "Big minor chords and low drums, for trailers and dramatic openings",
    recipe: { bpm: 88, chords: [[45, 52, 57, 60, 64], [41, 53, 57, 60, 65], [48, 52, 55, 60, 67], [43, 55, 59, 62, 67]], keys: "pad", drums: "epic", swing: 0 },
  },
];

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function add(ch: Stereo, i: number, v: number, pan: number) {
  const a = ((pan + 1) * Math.PI) / 4;
  ch[0][i]! += v * Math.cos(a);
  ch[1][i]! += v * Math.sin(a);
}

/** One note: a tone of `kind` from `at` for `len` seconds (plus its release). */
function note(ch: Stereo, rate: number, at: number, len: number, midi: number, gain: number, kind: Recipe["keys"] | "bass", pan: number) {
  const f = hz(midi);
  const attack = kind === "pad" ? 0.6 : kind === "bass" ? 0.01 : 0.004;
  const release = kind === "pad" ? 1.2 : kind === "piano" ? 0.5 : 0.12;
  const start = Math.round(at * rate);
  const n = Math.round((len + release) * rate);
  const end = Math.min(ch[0].length, start + n);
  const w = (2 * Math.PI * f) / rate;
  const detune = (2 * Math.PI * f * 1.004) / rate;
  for (let i = Math.max(0, start); i < end; i++) {
    const t = (i - start) / rate;
    let env = t < attack ? t / attack : 1;
    if (kind === "piano") env *= Math.exp(-t * 2.2);
    else if (kind === "pluck") env *= Math.exp(-t * 7);
    if (t > len) env *= Math.max(0, 1 - (t - len) / release);
    const p = w * (i - start);
    let v: number;
    if (kind === "pad") v = 0.5 * Math.sin(p) + 0.5 * Math.sin(detune * (i - start)) + 0.15 * Math.sin(2 * p);
    else if (kind === "piano") v = Math.sin(p) + 0.3 * Math.sin(2 * p) * Math.exp(-t * 4) + 0.1 * Math.sin(3 * p);
    else if (kind === "pluck") v = Math.sin(p) + 0.45 * Math.sin(2 * p) + 0.25 * Math.sin(3 * p) + 0.12 * Math.sin(4 * p);
    else v = Math.sin(p) + 0.25 * Math.sin(2 * p);
    add(ch, i, v * env * gain, pan);
  }
}

function kick(ch: Stereo, rate: number, at: number, gain: number, deep = false) {
  const start = Math.round(at * rate);
  const n = Math.round((deep ? 0.9 : 0.35) * rate);
  let ph = 0;
  for (let k = 0; k < n && start + k < ch[0].length; k++) {
    const t = k / rate;
    const f = (deep ? 38 : 48) + (deep ? 80 : 110) * Math.exp(-t * 28);
    ph += (2 * Math.PI * f) / rate;
    add(ch, start + k, Math.sin(ph) * Math.exp(-t * (deep ? 4 : 9)) * gain, 0);
  }
}

function noiseHit(ch: Stereo, rate: number, at: number, len: number, kind: "band" | "high", freq: number, gain: number, pan: number, seed: number) {
  const rnd = noiseSource(seed);
  const filter = new Biquad(kind, rate, kind === "band" ? 0.8 : 0.7);
  const start = Math.round(at * rate);
  const n = Math.round(len * rate);
  for (let k = 0; k < n && start + k < ch[0].length; k++) {
    const t = k / rate;
    add(ch, start + k, filter.run(rnd(), freq) * Math.exp(-t * (4 / len)) * gain, pan);
  }
}

/** Render `secs` of a style (stereo, `rate` Hz); `variation` changes the drum fills and voicing order. */
export function renderMusic(style: MusicStyle, secs: number, rate: number, variation = 0): Stereo {
  const r = style.recipe;
  const n = Math.max(1, Math.round(secs * rate));
  const ch: Stereo = [new Float32Array(n), new Float32Array(n)];
  const beat = 60 / r.bpm;
  const bar = beat * 4;
  // The last chord rings for the final two seconds (or bar), then the track ends.
  const tail = Math.min(secs * 0.5, Math.max(2, bar));
  const bars = Math.max(1, Math.floor((secs - tail) / bar) + 1);
  const rnd = noiseSource(1000 + variation * 7919);
  const off = (b: number, eighth: number) => b * bar + eighth * (beat / 2) + (eighth % 2 === 1 ? r.swing * (beat / 2) : 0);
  for (let b = 0; b < bars; b++) {
    const chord = r.chords[(b + variation) % r.chords.length]!;
    const last = b === bars - 1;
    const at = b * bar;
    const len = last ? Math.max(0.2, secs - at - 1.2) : bar;
    // Chords.
    if (r.keys === "pad") chord.forEach((m, k) => note(ch, rate, at, len, m, 0.12, "pad", (k / (chord.length - 1) - 0.5) * 0.8));
    else if (r.keys === "piano") {
      const hits = last ? [0] : [0, 3, 5];
      for (const e of hits) chord.forEach((m, k) => note(ch, rate, off(b, e) + k * 0.012, last ? len : beat * 1.5, m, 0.1, "piano", (k / (chord.length - 1) - 0.5) * 0.6));
    } else {
      const hits = last ? [0] : [0, 2, 3, 5, 6];
      for (const e of hits) chord.forEach((m, k) => note(ch, rate, off(b, e), last ? len : beat * 0.4, m + 12, 0.07, "pluck", (k % 2 ? 0.35 : -0.35)));
    }
    // Bass.
    const root = chord[0]! - 12;
    if (r.keys === "pad") note(ch, rate, at, len, root, 0.22, "bass", 0);
    else for (const e of last ? [0] : [0, 3, 4, 7]) note(ch, rate, off(b, e), last ? len : beat * 0.45, e === 7 ? root + 7 : root, 0.26, "bass", 0);
    if (last) break;
    // Drums.
    const fill = b % 4 === 3 && rnd() > -0.2;
    if (r.drums === "pop") {
      for (let q = 0; q < 4; q++) kick(ch, rate, at + q * beat, 0.6);
      for (const q of [1, 3]) noiseHit(ch, rate, at + q * beat, 0.18, "band", 1800, 0.35, 0, b * 10 + q);
      for (let e = 0; e < 8; e++) noiseHit(ch, rate, off(b, e), e % 2 ? 0.05 : 0.03, "high", 9000, 0.12, 0.3, b * 100 + e);
    } else if (r.drums === "lofi") {
      for (const e of fill ? [0, 3, 5] : [0, 5]) kick(ch, rate, off(b, e), 0.5);
      for (const q of [1, 3]) noiseHit(ch, rate, at + q * beat, 0.22, "band", 1300, 0.22, 0.1, b * 10 + q);
      for (let e = 0; e < 8; e++) noiseHit(ch, rate, off(b, e), 0.04, "high", 7000, e % 2 ? 0.05 : 0.08, -0.25, b * 100 + e);
    } else if (r.drums === "epic") {
      kick(ch, rate, at, 0.7, true);
      kick(ch, rate, at + 2 * beat, 0.55, true);
      if (fill) for (let e = 4; e < 8; e++) kick(ch, rate, off(b, e), 0.25 + 0.06 * e, true);
    }
  }
  if (r.crackle) {
    const pop = noiseSource(77 + variation);
    for (let i = 0; i < n; i++) {
      const v = pop();
      const hiss = v * 0.004;
      const click = v > 0.9997 ? 0.25 * Math.sign(pop()) : 0;
      add(ch, i, hiss + click, 0);
    }
  }
  // Fade out over the tail and gently limit, then leave headroom under voices.
  const fadeFrom = Math.max(0, n - Math.round(Math.min(tail, 2.5) * rate));
  for (let i = 0; i < n; i++) {
    const g = i >= fadeFrom ? 1 - (i - fadeFrom) / Math.max(1, n - fadeFrom) : 1;
    ch[0][i] = Math.tanh(ch[0][i]! * 1.2) * g;
    ch[1][i] = Math.tanh(ch[1][i]! * 1.2) * g;
  }
  return normalise(ch, -6);
}
