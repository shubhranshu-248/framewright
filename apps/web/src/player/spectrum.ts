import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { fft } from "./fft";

/**
 * The sound's spectrum over time, for audio visualisers: each media file's
 * sound is analysed once into BANDS log-spaced bands, FPS times a second,
 * and the timeline's spectrum at a moment is the loudest of the clips heard
 * then.
 */

export const BANDS = 32;
export const FPS = 60;
const WINDOW = 2048;
const LO_HZ = 45;
const HI_HZ = 14_000;
/** dBFS shown as empty and as full. */
const FLOOR_DB = -66;
const TOP_DB = -12;

export interface Analysis {
  /** frames x BANDS levels, 0..255. */
  levels: Uint8Array;
  frames: number;
}

/** FFT bin ranges [from, to) of each band at `rate`. */
export function bandBins(rate: number, n = WINDOW): [number, number][] {
  const out: [number, number][] = [];
  const binHz = rate / n;
  for (let b = 0; b < BANDS; b++) {
    const lo = LO_HZ * (HI_HZ / LO_HZ) ** (b / BANDS);
    const hi = LO_HZ * (HI_HZ / LO_HZ) ** ((b + 1) / BANDS);
    const from = Math.max(1, Math.floor(lo / binHz));
    const to = Math.max(from + 1, Math.min(n / 2, Math.ceil(hi / binHz)));
    out.push([from, to]);
  }
  return out;
}

/** Builds an Analysis from mono sound fed in pieces of any size. */
export class SpectrumBuilder {
  private readonly hop: number;
  private readonly ring = new Float32Array(WINDOW);
  private filled = 0;
  private sinceHop = 0;
  private readonly win = new Float32Array(WINDOW);
  private readonly bins: [number, number][];
  private readonly re = new Float32Array(WINDOW);
  private readonly im = new Float32Array(WINDOW);
  private readonly out: number[] = [];

  constructor(rate: number) {
    this.hop = rate / FPS;
    for (let i = 0; i < WINDOW; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1));
    this.bins = bandBins(rate);
  }

  push(mono: Float32Array): void {
    for (let i = 0; i < mono.length; i++) {
      this.ring[this.filled % WINDOW] = mono[i]!;
      this.filled++;
      if (++this.sinceHop >= this.hop) {
        this.sinceHop -= this.hop;
        this.frame();
      }
    }
  }

  /** One frame centred on the newest samples (the oldest window rolls in as silence). */
  private frame(): void {
    const start = this.filled - WINDOW;
    for (let i = 0; i < WINDOW; i++) {
      const k = start + i;
      this.re[i] = k >= 0 ? this.ring[k % WINDOW]! * this.win[i]! : 0;
      this.im[i] = 0;
    }
    fft(this.re, this.im);
    // A full-scale sine reads 0 dB: its peak bin is about WINDOW / 4.
    const norm = (WINDOW / 4) ** 2;
    for (const [from, to] of this.bins) {
      let p = 0;
      for (let k = from; k < to; k++) p = Math.max(p, (this.re[k]! ** 2 + this.im[k]! ** 2) / norm);
      const db = 10 * Math.log10(p + 1e-12);
      this.out.push(Math.round(255 * Math.min(1, Math.max(0, (db - FLOOR_DB) / (TOP_DB - FLOOR_DB)))));
    }
  }

  finish(): Analysis {
    return { levels: Uint8Array.from(this.out), frames: this.out.length / BANDS };
  }
}

/** Levels 0..1 at `secs` into the media, with a short release so bars fall gracefully. */
export function levelsAt(a: Analysis, secs: number): number[] {
  const f = Math.round(secs * FPS);
  const out = new Array<number>(BANDS).fill(0);
  if (f < 0 || f >= a.frames) return out;
  for (let b = 0; b < BANDS; b++) {
    let v = 0;
    for (let back = 0; back < 6 && f - back >= 0; back++) v = Math.max(v, (a.levels[(f - back) * BANDS + b]! / 255) * (1 - back * 0.12));
    out[b] = v;
  }
  return out;
}

type Loader = (fingerprint: string, onChunk: (mono: Float32Array, rate: number) => void) => Promise<void>;

let loader: Loader | null = null;
const cache = new Map<string, Analysis | null>();
const pending = new Map<string, Promise<Analysis | null>>();
const listeners = new Set<() => void>();

/** How media sound is decoded (set by the app; tests leave it unset). */
export function setSpectrumLoader(fn: Loader | null): void {
  loader = fn;
}

/** Called whenever a new analysis is ready (the viewer redraws). */
export function onSpectrumReady(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Put an analysis in the cache directly (tests, and media analysed elsewhere). */
export function storeAnalysis(fingerprint: string, a: Analysis | null): void {
  cache.set(fingerprint, a);
}

/** The analysis of a media file's sound, made once. Null when it cannot be read. */
export function analysisOf(fingerprint: string): Promise<Analysis | null> {
  if (cache.has(fingerprint)) return Promise.resolve(cache.get(fingerprint)!);
  const running = pending.get(fingerprint);
  if (running) return running;
  if (!loader) return Promise.resolve(null);
  let builder: SpectrumBuilder | null = null;
  const job = loader(fingerprint, (mono, rate) => {
    builder ??= new SpectrumBuilder(rate);
    builder.push(mono);
  })
    .then(() => (builder ? (builder as SpectrumBuilder).finish() : null))
    .catch(() => null)
    .then((a) => {
      cache.set(fingerprint, a);
      pending.delete(fingerprint);
      for (const fn of listeners) fn();
      return a;
    });
  pending.set(fingerprint, job);
  return job;
}

/** True when some title on the timeline draws a visualiser. */
export function usesVisualiser(view: ProjectView): boolean {
  return view.tracks.some((t) => t.clips.some((c) => c.title?.visual && c.title.visual !== "none"));
}

function heardClips(view: ProjectView) {
  const anySolo = view.tracks.some((t) => t.solo);
  const trackHeard = (t: { muted?: boolean; solo?: boolean }) => !t.muted && (!anySolo || !!t.solo);
  const sound = new Map(view.media.filter((m) => m.hasAudio).map((m) => [m.id, m]));
  return view.tracks.filter((t) => trackHeard(t)).flatMap((t) => t.clips.filter((c) => !c.title && !c.adjustment && !c.silent && !c.muted && !c.freeze && sound.has(c.media)).map((c) => ({ c, m: sound.get(c.media)! })));
}

/**
 * The timeline's spectrum at `t` seconds: per band, the loudest of the clips
 * heard then. Media not analysed yet start analysing and count as silent.
 */
export function spectrumAt(view: ProjectView, t: number): number[] {
  const out = new Array<number>(BANDS).fill(0);
  for (const { c, m } of heardClips(view)) {
    const start = flicksToSeconds(c.start);
    const end = start + flicksToSeconds(c.duration);
    if (t < start || t >= end) continue;
    const a = cache.get(m.fingerprint);
    if (a === undefined) {
      void analysisOf(m.fingerprint);
      continue;
    }
    if (!a) continue;
    const speed = (c.speed ?? 1000) / 1000;
    let src = flicksToSeconds(c.sourceIn) + (t - start) * speed;
    if (c.reversed) src = flicksToSeconds(m.duration) - src;
    const lv = levelsAt(a, src);
    for (let b = 0; b < BANDS; b++) out[b] = Math.max(out[b]!, Math.round(lv[b]! * 100) / 100);
  }
  return out;
}

/** Analyse every sound the timeline plays, when a visualiser needs it (before an export). */
export async function prepareSpectra(view: ProjectView): Promise<void> {
  if (!usesVisualiser(view)) return;
  const prints = new Set(heardClips(view).map(({ m }) => m.fingerprint));
  await Promise.all([...prints].map((p) => analysisOf(p)));
}

/** The analyses an export of `view` needs, worked out here, to hand to the export worker. */
export async function spectraFor(view: ProjectView): Promise<Record<string, Analysis | null>> {
  if (!usesVisualiser(view)) return {};
  await prepareSpectra(view);
  const out: Record<string, Analysis | null> = {};
  for (const { m } of heardClips(view)) out[m.fingerprint] = cache.get(m.fingerprint) ?? null;
  return out;
}

/** Fill the cache with analyses made elsewhere (in the export worker, which cannot decode them). */
export function seedSpectra(entries: Record<string, Analysis | null>): void {
  for (const [fp, a] of Object.entries(entries)) cache.set(fp, a);
}
