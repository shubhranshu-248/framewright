import { flicksToSeconds, secondsToFlicks, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { monoOf } from "./silences";

/**
 * Sync by sound (8.15, multicam audio-sync): line up clips recorded at the
 * same time, such as a camera and a separate microphone, by matching their
 * sound. Each clip's sound becomes an onset curve (where it gets louder,
 * 1 ms steps); the offset where the curves agree best is found by
 * cross-correlation, and the clips move as one undo step.
 */

/** Onset curve rate, steps per second. */
export const ENV_RATE = 1000;
/** Longest stretch of each clip listened to, seconds. */
const MAX_SECS = 180;

/** Where the sound gets louder, one value per 1/ENV_RATE s, zero-mean, unit length. */
export function onsetCurve(mono: Float32Array, rate: number): Float64Array {
  const step = rate / ENV_RATE;
  const n = Math.floor(mono.length / step);
  const env = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const a = Math.floor(i * step);
    const b = Math.floor((i + 1) * step);
    for (let k = a; k < b; k++) sum += mono[k]! * mono[k]!;
    env[i] = Math.log1p(1000 * Math.sqrt(sum / Math.max(1, b - a)));
  }
  const out = new Float64Array(n);
  for (let i = 1; i < n; i++) out[i] = Math.max(0, env[i]! - env[i - 1]!);
  let mean = 0;
  for (const v of out) mean += v;
  mean /= Math.max(1, n);
  let norm = 0;
  for (let i = 0; i < n; i++) {
    out[i] = out[i]! - mean;
    norm += out[i]! * out[i]!;
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < n; i++) out[i] = out[i]! / norm;
  return out;
}

/** In-place radix-2 FFT (double precision, power-of-two length); `inverse` skips the 1/n. */
function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const cr = Math.cos(ang * k);
        const ci = Math.sin(ang * k);
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
      }
    }
  }
}

/**
 * The lag (in steps) where `b` best matches `a`: b[t] ≈ a[t + lag]. Also
 * how sure: the peak's correlation (0..1 for unit curves) and how far it
 * stands above the next best peak elsewhere.
 */
export function bestLag(a: Float64Array, b: Float64Array): { lag: number; score: number; margin: number } {
  let n = 1;
  while (n < a.length + b.length) n <<= 1;
  const ar = new Float64Array(n);
  const ai = new Float64Array(n);
  const br = new Float64Array(n);
  const bi = new Float64Array(n);
  ar.set(a);
  br.set(b);
  fft(ar, ai);
  fft(br, bi);
  // A · conj(B): its inverse is c[lag] = Σ a[t + lag] b[t].
  for (let i = 0; i < n; i++) {
    const r = ar[i]! * br[i]! + ai[i]! * bi[i]!;
    const im = ai[i]! * br[i]! - ar[i]! * bi[i]!;
    ar[i] = r;
    ai[i] = im;
  }
  fft(ar, ai, true);
  const at = (lag: number) => ar[(lag + n) % n]! / n;
  let lag = 0;
  let score = -Infinity;
  for (let l = -(b.length - 1); l < a.length; l++) {
    const v = at(l);
    if (v > score) {
      score = v;
      lag = l;
    }
  }
  // Runner-up away from the peak (more than 50 ms off).
  let second = -Infinity;
  for (let l = -(b.length - 1); l < a.length; l++) {
    if (Math.abs(l - lag) > ENV_RATE / 20) second = Math.max(second, at(l));
  }
  return { lag, score, margin: score - Math.max(0, second) };
}

/** A sync is trusted when the match is clear: decent correlation that stands out. */
export const trusted = (m: { score: number; margin: number }): boolean => m.score >= 0.12 && m.margin >= 0.04;

export const useSync = create<{ busy: boolean }>(() => ({ busy: false }));

interface Placed {
  clip: ClipView;
  track: string;
}

function soundClips(view: ProjectView, ids: string[]): Placed[] {
  const withSound = new Set(view.media.filter((m) => m.hasAudio).map((m) => m.id));
  const out: Placed[] = [];
  for (const id of ids) {
    for (const t of view.tracks) {
      const c = t.clips.find((x) => x.id === id);
      if (c && withSound.has(c.media) && !c.title && !c.freeze && !c.silent) out.push({ clip: c, track: t.id });
    }
  }
  return out;
}

async function curveOf(view: ProjectView, c: ClipView): Promise<Float64Array> {
  const media = view.media.find((m) => m.id === c.media)!;
  const from = flicksToSeconds(c.sourceIn);
  const to = Math.min(from + flicksToSeconds(c.duration), from + MAX_SECS, flicksToSeconds(media.duration));
  const { mono, rate } = await monoOf(media.fingerprint, from, to);
  return onsetCurve(mono, rate);
}

/**
 * Line up the selected clips with the first one picked, by their sound.
 * Returns how many clips moved.
 */
export async function syncSelectedBySound(): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useSync.getState().busy) return 0;
  const view = session.view();
  const placed = soundClips(view, useSelection.getState().clips);
  if (placed.length < 2) {
    useProject.setState({ notice: "Select two or more clips with sound; the first one you pick stays put" });
    return 0;
  }
  const odd = placed.find((p) => p.clip.reversed || (p.clip.speed ?? 1000) !== 1000);
  if (odd) {
    useProject.setState({ notice: "Sync by sound needs clips at normal speed, playing forwards" });
    return 0;
  }
  useSync.setState({ busy: true });
  useProject.setState({ notice: "Listening to match the sound…" });
  try {
    const [ref, ...rest] = placed;
    const refCurve = await curveOf(view, ref!.clip);
    const moves: { clip: string; track: string; start: number }[] = [];
    let unsure = 0;
    for (const p of rest) {
      const m = bestLag(refCurve, await curveOf(view, p.clip));
      if (!trusted(m)) {
        unsure += 1;
        continue;
      }
      const start = flicksToSeconds(ref!.clip.start) + m.lag / ENV_RATE;
      moves.push({ clip: p.clip.id, track: p.track, start });
    }
    if (!moves.length) {
      useProject.setState({ notice: "Could not find the same sound in these clips" });
      return 0;
    }
    // Nothing may start before 0: shift the whole group (the first clip too) right if needed.
    const early = Math.min(0, ...moves.map((m) => m.start));
    const all = early < 0 ? [{ clip: ref!.clip.id, track: ref!.track, start: flicksToSeconds(ref!.clip.start) }, ...moves] : moves;
    const now = session.view();
    const same = placed.every((p) => now.tracks.flatMap((t) => t.clips).find((x) => x.id === p.clip.id)?.start === p.clip.start);
    if (!same) {
      useProject.setState({ notice: "The clips changed while listening; try again" });
      return 0;
    }
    session.moveClips(all.map((m) => ({ clip: m.clip, track: m.track, start: secondsToFlicks(Math.max(0, m.start - early)) })));
    const n = moves.length;
    useProject.setState({
      notice: `Synced ${n} clip${n === 1 ? "" : "s"} by sound${unsure ? `; ${unsure} had no clear match and stayed put` : ""}`,
    });
    return n;
  } catch (err) {
    useProject.setState({ notice: `Could not sync: ${err instanceof Error ? err.message : String(err)}` });
    return 0;
  } finally {
    useSync.setState({ busy: false });
  }
}
