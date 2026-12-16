/**
 * Sound effects made by the app itself (no samples, no licences): each one
 * is synthesised from oscillators and filtered noise, the same every time.
 */

export interface SoundEffect {
  id: string;
  name: string;
  hint: string;
  secs: number;
  /** Left and right channels at `rate` samples per second. */
  render: (rate: number) => [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
}

/** A small repeatable random source (mulberry32). */
export function noiseSource(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 * 2 - 1;
  };
}

type FilterKind = "low" | "high" | "band";

/** A two-pole filter (RBJ cookbook) whose frequency can move every sample. */
export class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(
    private readonly kind: FilterKind,
    private readonly rate: number,
    private readonly q = 0.9,
  ) {}
  run(x: number, freq: number): number {
    const w = (2 * Math.PI * Math.min(freq, this.rate * 0.45)) / this.rate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * this.q);
    let b0: number, b1: number, b2: number;
    if (this.kind === "low") [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
    else if (this.kind === "high") [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
    else [b0, b1, b2] = [alpha, 0, -alpha];
    const a0 = 1 + alpha;
    const a1 = -2 * cos;
    const a2 = 1 - alpha;
    const y = (b0 * x + b1 * this.x1 + b2 * this.x2 - a1 * this.y1 - a2 * this.y2) / a0;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Scale both channels so the loudest sample sits at -3 dBFS. */
export function normalise(ch: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>], peakDb = -3): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  let peak = 0;
  for (const c of ch) for (const v of c) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) {
    const k = 10 ** (peakDb / 20) / peak;
    for (const c of ch) for (let i = 0; i < c.length; i++) c[i]! *= k;
  }
  return ch;
}

/** Equal-power placement of a mono sample, pan -1..1. */
function place(l: Float32Array, r: Float32Array, i: number, v: number, pan = 0) {
  const a = ((pan + 1) * Math.PI) / 4;
  l[i]! += v * Math.cos(a);
  r[i]! += v * Math.sin(a);
}

function make(secs: number, rate: number, body: (l: Float32Array, r: Float32Array, n: number) => void): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const n = Math.max(1, Math.round(secs * rate));
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  body(l, r, n);
  // 3 ms fade at both ends so nothing clicks.
  const edge = Math.min(n >> 1, Math.round(rate * 0.003));
  for (let i = 0; i < edge; i++) {
    const g = i / edge;
    l[i]! *= g;
    r[i]! *= g;
    l[n - 1 - i]! *= g;
    r[n - 1 - i]! *= g;
  }
  return normalise([l, r]);
}

/** Rise to 1 at `peak` (0..1 of the length), then fall away. */
const hump = (f: number, peak: number) => (f < peak ? (f / peak) ** 2 : (1 - (f - peak) / (1 - peak)) ** 2);

function whoosh(secs: number, lo: number, hi: number, seed: number) {
  return (rate: number) =>
    make(secs, rate, (l, r, n) => {
      const rnd = noiseSource(seed);
      const bp = new Biquad("band", rate, 1.4);
      const lp = new Biquad("low", rate, 0.7);
      for (let i = 0; i < n; i++) {
        const f = i / n;
        const freq = lo * (hi / lo) ** hump(f, 0.55);
        const v = lp.run(bp.run(rnd(), freq), freq * 3) * hump(f, 0.55);
        place(l, r, i, v, -0.8 + 1.6 * f);
      }
    });
}

function tone(rate: number, l: Float32Array, r: Float32Array, at: number, secs: number, freq: number, decay: number, gain = 1, pan = 0) {
  const s = Math.round(at * rate);
  const n = Math.min(l.length - s, Math.round(secs * rate));
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const attack = Math.min(1, t / 0.004);
    place(l, r, s + i, gain * attack * Math.exp(-t / decay) * Math.sin(2 * Math.PI * freq * t), pan);
  }
}

function bell(rate: number, l: Float32Array, r: Float32Array, at: number, freq: number, len: number, gain = 1) {
  // Inharmonic partials, the higher ones dying first.
  const partials: [number, number, number][] = [
    [1, 1, 1],
    [2.76, 0.5, 0.45],
    [5.4, 0.25, 0.25],
    [8.93, 0.12, 0.12],
  ];
  for (const [m, g, d] of partials) tone(rate, l, r, at, len, freq * m, (len / 3) * d, gain * g);
}

export const SOUND_EFFECTS: readonly SoundEffect[] = [
  { id: "whoosh", name: "Whoosh", hint: "Air rushing past, left to right", secs: 0.9, render: whoosh(0.9, 250, 3200, 11) },
  { id: "swish", name: "Quick swish", hint: "A short swipe for fast cuts and text", secs: 0.35, render: whoosh(0.35, 600, 5200, 23) },
  {
    id: "riser",
    name: "Riser",
    hint: "Builds tension for three seconds, then stops dead: cut on the end",
    secs: 3,
    render: (rate) =>
      make(3, rate, (l, r, n) => {
        const rnd = noiseSource(5);
        const hp = new Biquad("high", rate, 0.7);
        let ph = 0;
        for (let i = 0; i < n; i++) {
          const f = i / n;
          const freq = 110 * 8 ** f;
          ph = (ph + freq / rate) % 1;
          const saw = 2 * ph - 1;
          const air = hp.run(rnd(), 400 + 6000 * f);
          const v = (0.5 * saw + 0.8 * air) * f ** 2.2;
          place(l, r, i, v, Math.sin(f * 20) * 0.4 * f);
        }
      }),
  },
  {
    id: "impact",
    name: "Impact",
    hint: "A deep hit for titles and big moments",
    secs: 1.6,
    render: (rate) =>
      make(1.6, rate, (l, r, n) => {
        const rnd = noiseSource(7);
        const lp = new Biquad("low", rate, 0.7);
        let ph = 0;
        for (let i = 0; i < n; i++) {
          const t = i / rate;
          const freq = 35 + 55 * Math.exp(-t / 0.08);
          ph += (2 * Math.PI * freq) / rate;
          const body = Math.sin(ph) * Math.exp(-t / 0.45);
          const crack = lp.run(rnd(), 2500 * Math.exp(-t / 0.1) + 200) * Math.exp(-t / 0.06);
          place(l, r, i, body + 0.9 * crack);
        }
      }),
  },
  {
    id: "pop",
    name: "Pop",
    hint: "A bubbly pop for stickers and captions appearing",
    secs: 0.16,
    render: (rate) =>
      make(0.16, rate, (l, r, n) => {
        let ph = 0;
        for (let i = 0; i < n; i++) {
          const t = i / rate;
          ph += (2 * Math.PI * (300 + 900 * Math.exp(-t / 0.02))) / rate;
          place(l, r, i, Math.sin(ph) * Math.exp(-t / 0.035));
        }
      }),
  },
  {
    id: "click",
    name: "Click",
    hint: "A crisp UI click",
    secs: 0.05,
    render: (rate) =>
      make(0.05, rate, (l, r, n) => {
        const rnd = noiseSource(3);
        const bp = new Biquad("band", rate, 2);
        for (let i = 0; i < n; i++) place(l, r, i, bp.run(rnd(), 3500) * Math.exp(-i / rate / 0.006));
      }),
  },
  {
    id: "ding",
    name: "Ding",
    hint: "A clear bell",
    secs: 2.2,
    render: (rate) => make(2.2, rate, (l, r) => bell(rate, l, r, 0, 880, 2.2)),
  },
  {
    id: "chime",
    name: "Notification",
    hint: "Two soft rising notes",
    secs: 1.4,
    render: (rate) =>
      make(1.4, rate, (l, r) => {
        bell(rate, l, r, 0, 1046.5, 1.2, 0.8);
        bell(rate, l, r, 0.16, 1568, 1.2, 0.8);
      }),
  },
  {
    id: "success",
    name: "Success",
    hint: "A bright rising arpeggio",
    secs: 1.3,
    render: (rate) =>
      make(1.3, rate, (l, r) => {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, k) => {
          tone(rate, l, r, k * 0.09, 1, f, 0.35, 1, -0.3 + k * 0.2);
          tone(rate, l, r, k * 0.09, 1, f * 2, 0.15, 0.25);
        });
      }),
  },
  {
    id: "fail",
    name: "Fail",
    hint: "Two sagging notes for a miss",
    secs: 1.1,
    render: (rate) =>
      make(1.1, rate, (l, r, n) => {
        const notes: [number, number, number][] = [
          [0, 0.3, 392],
          [0.32, 0.75, 370],
        ];
        for (const [at, len, f0] of notes) {
          const s = Math.round(at * rate);
          let ph = 0;
          for (let i = 0; i < Math.round(len * rate) && s + i < n; i++) {
            const t = i / rate;
            const f = f0 * (1 - 0.08 * (t / len));
            ph = (ph + f / rate) % 1;
            const sq = ph < 0.5 ? 1 : -1;
            const env = Math.min(1, t / 0.01) * Math.exp(-t / (len * 0.9));
            place(l, r, s + i, (0.6 * sq + 0.4 * Math.sin(2 * Math.PI * ph)) * env);
          }
        }
      }),
  },
  {
    id: "glitch",
    name: "Glitch",
    hint: "Digital stutter for transitions",
    secs: 0.7,
    render: (rate) =>
      make(0.7, rate, (l, r, n) => {
        const rnd = noiseSource(19);
        let i = 0;
        while (i < n) {
          const len = Math.round(rate * (0.01 + 0.05 * Math.abs(rnd())));
          const kind = Math.floor(Math.abs(rnd()) * 3);
          const freq = 80 + Math.abs(rnd()) * 2400;
          const pan = rnd() * 0.9;
          const gain = rnd() > -0.4 ? 1 : 0;
          for (let k = 0; k < len && i < n; k++, i++) {
            const t = k / rate;
            const v = kind === 0 ? (Math.sin(2 * Math.PI * freq * t) > 0 ? 1 : -1) : kind === 1 ? Math.round(rnd() * 3) / 3 : Math.sin(2 * Math.PI * freq * t);
            place(l, r, i, 0.7 * gain * v, pan);
          }
        }
      }),
  },
  {
    id: "typing",
    name: "Typing",
    hint: "Two seconds of keys, for typewriter titles",
    secs: 2,
    render: (rate) =>
      make(2, rate, (l, r, n) => {
        const rnd = noiseSource(29);
        const bp = new Biquad("band", rate, 3);
        let at = 0.02;
        const hits: [number, number, number][] = [];
        while (at < 1.95) {
          hits.push([at, 2000 + 2500 * Math.abs(rnd()), 0.5 + 0.5 * Math.abs(rnd())]);
          at += 0.06 + 0.12 * Math.abs(rnd());
        }
        for (const [t0, freq, g] of hits) {
          const s = Math.round(t0 * rate);
          for (let k = 0; k < rate * 0.03 && s + k < n; k++) place(l, r, s + k, g * bp.run(rnd(), freq) * Math.exp(-k / rate / 0.005), rnd() * 0.3);
        }
      }),
  },
  {
    id: "heartbeat",
    name: "Heartbeat",
    hint: "Two low beats, for suspense",
    secs: 1.8,
    render: (rate) =>
      make(1.8, rate, (l, r) => {
        for (const [at, g] of [
          [0.05, 1],
          [0.3, 0.7],
          [0.95, 1],
          [1.2, 0.7],
        ] as const)
          tone(rate, l, r, at, 0.4, 52, 0.08, g);
      }),
  },
  {
    id: "shutter",
    name: "Camera shutter",
    hint: "A snapshot click, for freeze frames and photos",
    secs: 0.3,
    render: (rate) =>
      make(0.3, rate, (l, r, n) => {
        const rnd = noiseSource(41);
        const hp = new Biquad("high", rate, 0.8);
        for (const [at, g, d] of [
          [0, 1, 0.012],
          [0.11, 0.7, 0.02],
        ] as const) {
          const s = Math.round(at * rate);
          for (let k = 0; k < rate * 0.12 && s + k < n; k++) place(l, r, s + k, g * hp.run(rnd(), 1800) * Math.exp(-k / rate / d));
        }
      }),
  },
  {
    id: "kaching",
    name: "Cash register",
    hint: "Ka-ching, for prices, deals and wins",
    secs: 1.4,
    render: (rate) =>
      make(1.4, rate, (l, r, n) => {
        const rnd = noiseSource(57);
        const bp = new Biquad("band", rate, 1.5);
        for (let i = 0; i < rate * 0.08 && i < n; i++) place(l, r, i, 0.8 * bp.run(rnd(), 2500) * Math.exp(-i / rate / 0.02));
        bell(rate, l, r, 0.09, 2093, 1.3, 0.9);
        bell(rate, l, r, 0.09, 2637, 1.3, 0.6);
      }),
  },
  {
    id: "scratch",
    name: "Record scratch",
    hint: "A record stops dead, for a sudden turn",
    secs: 0.6,
    render: (rate) =>
      make(0.6, rate, (l, r, n) => {
        const rnd = noiseSource(77);
        const bp = new Biquad("band", rate, 2.5);
        for (let i = 0; i < n; i++) {
          const f = i / n;
          // Two quick back-and-forth sweeps, the second longer and falling.
          const sweep = f < 0.3 ? Math.sin((Math.PI * f) / 0.3) : Math.sin((Math.PI * (f - 0.3)) / 0.7) * (1 - f);
          place(l, r, i, bp.run(rnd(), 400 + 2600 * Math.abs(sweep)) * Math.abs(sweep));
        }
      }),
  },
  {
    id: "boing",
    name: "Boing",
    hint: "A springy bounce, for comedy and pop-ups",
    secs: 0.8,
    render: (rate) =>
      make(0.8, rate, (l, r, n) => {
        let ph = 0;
        for (let i = 0; i < n; i++) {
          const t = i / rate;
          const freq = 180 + 140 * Math.sin(2 * Math.PI * 9 * t) * Math.exp(-t / 0.35) + 120 * Math.exp(-t / 0.05);
          ph += (2 * Math.PI * freq) / rate;
          place(l, r, i, Math.sin(ph) * Math.exp(-t / 0.3));
        }
      }),
  },
];
