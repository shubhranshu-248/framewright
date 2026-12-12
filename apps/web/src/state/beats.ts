import { flicksToSeconds, secondsToFlicks, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { playbackSource } from "./media-files";

/**
 * Beat detection (8.7): the music's onsets are found from how its spectrum
 * rises frame to frame, the tempo from how that onset curve repeats, and the
 * beats by dynamic programming (strong onsets, steady spacing). The beats go
 * on the timeline ruler, and clip edges snap to them, so cutting to the
 * music is a drag.
 */

const FRAME = 1024;
const HOP = 512;

/** In-place radix-2 FFT of a power-of-two length. */
function fft(re: Float32Array, im: Float32Array): void {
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
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/**
 * Onset strength per hop: the summed rise of the log spectrum from the hop
 * before, with the slow trend taken out. Returns the curve and seconds per hop.
 */
export function onsetEnvelope(mono: Float32Array, rate: number): { env: Float32Array; hopSecs: number } {
  const hops = Math.max(0, Math.floor((mono.length - FRAME) / HOP) + 1);
  const env = new Float32Array(hops);
  const win = new Float32Array(FRAME).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
  const re = new Float32Array(FRAME);
  const im = new Float32Array(FRAME);
  let prev = new Float32Array(FRAME / 2);
  let cur = new Float32Array(FRAME / 2);
  for (let h = 0; h < hops; h++) {
    const off = h * HOP;
    for (let i = 0; i < FRAME; i++) {
      re[i] = mono[off + i]! * win[i]!;
      im[i] = 0;
    }
    fft(re, im);
    let flux = 0;
    for (let k = 1; k < FRAME / 2; k++) {
      const m = Math.log1p(100 * Math.hypot(re[k]!, im[k]!));
      cur[k] = m;
      if (h > 0) flux += Math.max(0, m - prev[k]!);
    }
    env[h] = flux;
    [prev, cur] = [cur, prev];
  }
  // Take out the local average (about 0.25 s) so loud passages do not swamp quiet ones.
  const hopSecs = HOP / rate;
  const half = Math.max(1, Math.round(0.125 / hopSecs));
  const out = new Float32Array(hops);
  let sum = 0;
  for (let i = 0; i < Math.min(hops, half); i++) sum += env[i]!;
  for (let i = 0; i < hops; i++) {
    if (i + half < hops) sum += env[i + half]!;
    if (i - half - 1 >= 0) sum -= env[i - half - 1]!;
    const n = Math.min(hops - 1, i + half) - Math.max(0, i - half) + 1;
    out[i] = Math.max(0, env[i]! - sum / n);
  }
  return { env: out, hopSecs };
}

/** Beat period in hops, from the onset curve's autocorrelation (60-200 BPM, leaning to 120). */
export function beatPeriod(env: Float32Array, hopSecs: number): number {
  const minLag = Math.max(1, Math.round(60 / 200 / hopSecs));
  const maxLag = Math.round(60 / 60 / hopSecs);
  const prefer = 60 / 120 / hopSecs;
  // Smear onsets over a few hops so a period that is not a whole number of
  // hops still lines up with itself.
  const sm = new Float32Array(env.length);
  const k = [1, 2, 3, 2, 1];
  for (let i = 0; i < env.length; i++) for (let j = -2; j <= 2; j++) sm[i] = sm[i]! + (env[i + j] ?? 0) * k[j + 2]!;
  let best = minLag;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= Math.min(maxLag, sm.length - 1); lag++) {
    let s = 0;
    for (let i = lag; i < sm.length; i++) s += sm[i]! * sm[i - lag]!;
    s /= sm.length - lag;
    // A gentle preference for tempos near 120 BPM settles half/double-time doubt.
    const w = Math.exp(-0.5 * (Math.log2(lag / prefer) / 1) ** 2);
    if (s * w > bestScore) {
      bestScore = s * w;
      best = lag;
    }
  }
  return best;
}

/** Beat hops by dynamic programming: strong onsets about one period apart. */
export function trackBeats(env: Float32Array, period: number, tightness = 100): number[] {
  const n = env.length;
  if (n === 0 || period < 1) return [];
  let max = 0;
  for (const v of env) max = Math.max(max, v);
  if (max <= 0) return [];
  const score = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const local = env[i]! / max;
    let bestPrev = -1;
    let bestVal = -Infinity;
    const lo = Math.max(0, i - Math.round(2 * period));
    const hi = i - Math.round(period / 2);
    for (let j = lo; j <= hi; j++) {
      const v = score[j]! - tightness * Math.log((i - j) / period) ** 2;
      if (v > bestVal) {
        bestVal = v;
        bestPrev = j;
      }
    }
    score[i] = local + (bestPrev >= 0 ? Math.max(0, bestVal) : 0);
    back[i] = bestPrev >= 0 && bestVal > 0 ? bestPrev : -1;
  }
  // Start from the best score in the last period and walk back.
  let end = n - 1;
  for (let i = Math.max(0, n - Math.round(period)); i < n; i++) if (score[i]! > score[end]!) end = i;
  const beats: number[] = [];
  for (let i = end; i >= 0; i = back[i]!) {
    beats.push(i);
    if (back[i]! < 0) break;
  }
  return beats.reverse();
}

/** Beat times (seconds from the start of `mono`) and the tempo. */
export function detectBeats(mono: Float32Array, rate: number): { times: number[]; bpm: number } {
  const { env, hopSecs } = onsetEnvelope(mono, rate);
  if (env.length < 8) return { times: [], bpm: 0 };
  const period = beatPeriod(env, hopSecs);
  // An onset is reported a little after the sound starts (half a frame).
  const lead = (FRAME / 2 - HOP / 2) / rate;
  const times = trackBeats(env, period).map((h) => Math.max(0, h * hopSecs + lead));
  return { times, bpm: 60 / (period * hopSecs) };
}

export const useBeats = create<{ busy: boolean }>(() => ({ busy: false }));

function selectedSoundClip(view: ProjectView): ClipView | null {
  const sel = useSelection.getState();
  const id = sel.clip ?? sel.clips[0];
  const withSound = new Set(view.media.filter((m) => m.hasAudio).map((m) => m.id));
  for (const t of view.tracks) {
    const c = t.clips.find((x) => x.id === id);
    if (c && withSound.has(c.media) && !c.title && !c.freeze) return c;
  }
  return null;
}

/** Find the beats of the selected clip's sound and put them on the timeline (one undo step). */
export async function markBeatsOfSelected(): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useBeats.getState().busy) return 0;
  const view = session.view();
  const c = selectedSoundClip(view);
  const media = c && view.media.find((m) => m.id === c.media);
  if (!c || !media) {
    useProject.setState({ notice: "Select a clip with music to mark its beats" });
    return 0;
  }
  const speed = (c.speed ?? 1000) / 1000;
  // A reversed clip's source times count back from the end of the file:
  // read the real stretch, then mirror the beats.
  const total = flicksToSeconds(media.duration);
  const vFrom = flicksToSeconds(c.sourceIn);
  const vTo = vFrom + flicksToSeconds(c.duration) * speed;
  const [from, to] = c.reversed ? [total - vTo, total - vFrom] : [vFrom, vTo];
  useBeats.setState({ busy: true });
  useProject.setState({ notice: "Listening for the beat…" });
  try {
    const src = await playbackSource(media.fingerprint);
    if (!src) throw new Error("the file is offline");
    const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await import("mediabunny");
    const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) throw new Error("the sound cannot be decoded");
    const rate = track.sampleRate;
    const mono = new Float32Array(Math.ceil((to - from) * rate) + rate);
    let start: number | null = null;
    for await (const b of new AudioBufferSink(track).buffers(from, to)) {
      start ??= b.timestamp;
      const at = Math.round((b.timestamp - start) * rate);
      const chans = b.buffer.numberOfChannels;
      for (let ch = 0; ch < chans; ch++) {
        const d = b.buffer.getChannelData(ch);
        for (let i = 0; i < d.length && at + i < mono.length; i++) if (at + i >= 0) mono[at + i]! += d[i]! / chans;
      }
    }
    const { times, bpm } = detectBeats(mono, rate);
    const startSecs = flicksToSeconds(c.start);
    const endSecs = startSecs + flicksToSeconds(c.duration);
    const offset = (start ?? from) - from;
    // Media time of each beat, then its place on the timeline.
    const virtual = times.map((t) => (c.reversed ? total - (from + t + offset) : from + t + offset));
    const onTimeline = virtual
      .map((v) => startSecs + (v - vFrom) / speed)
      .filter((t) => t >= startSecs && t < endSecs)
      .sort((a, b) => a - b);
    if (onTimeline.length < 2) {
      useProject.setState({ notice: "No steady beat found in this clip" });
      return 0;
    }
    // Beats from other clips stay; this clip's stretch is replaced.
    const kept = (session.view().beats ?? []).filter((b) => b < c.start || b >= c.start + c.duration);
    session.setBeats([...kept, ...onTimeline.map((t) => secondsToFlicks(t))]);
    useProject.setState({ notice: `Marked ${onTimeline.length} beats (about ${Math.round(bpm * speed)} BPM)` });
    return onTimeline.length;
  } catch (err) {
    useProject.setState({ notice: `Could not find the beat: ${err instanceof Error ? err.message : String(err)}` });
    return 0;
  } finally {
    useBeats.setState({ busy: false });
  }
}

export function clearBeats(): void {
  const session = useProject.getState().session;
  if (!session || !(session.view().beats ?? []).length) return;
  session.setBeats([]);
  useProject.setState({ notice: "Cleared the beats" });
}
