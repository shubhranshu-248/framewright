import { FLICKS_PER_SECOND, flicksToSeconds, secondsToFlicks, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { fft } from "../player/fft";
import { detectBeats } from "./beats";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Fit music to the video: the song is cut (or a stretch of it repeated) on
 * the beat so it ends with the picture, keeping its opening and its ending.
 * The join is placed where the music on both sides sounds most alike, on
 * the same beat of the bar, so the edit is hard to hear. Any small overrun
 * is faded out at the end. One undo step.
 */

/** Beats in a bar. */
const BAR = 4;
/** Spectrum bands per beat. */
const BANDS = 16;
const FRAME = 4096;

/** A coarse spectrum (log energy in BANDS log-spaced bands, 60 Hz-10 kHz) at each beat. */
export function beatSpectra(mono: Float32Array, rate: number, beats: readonly number[]): Float32Array[] {
  const re = new Float32Array(FRAME);
  const im = new Float32Array(FRAME);
  const edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.round((60 * Math.pow(10_000 / 60, i / BANDS) * FRAME) / rate));
  return beats.map((t) => {
    const at = Math.round(t * rate);
    for (let i = 0; i < FRAME; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME);
      re[i] = (mono[at + i] ?? 0) * w;
      im[i] = 0;
    }
    fft(re, im);
    const out = new Float32Array(BANDS);
    for (let b = 0; b < BANDS; b++) {
      let e = 0;
      for (let k = edges[b]!; k < Math.max(edges[b]! + 1, edges[b + 1]!); k++) e += re[k]! * re[k]! + im[k]! * im[k]!;
      out[b] = Math.log10(e + 1e-9);
    }
    return out;
  });
}

function distance(a: Float32Array | undefined, b: Float32Array | undefined): number {
  if (!a || !b) return 10;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i]! - b[i]!);
  return d / a.length;
}

export interface FitPlan {
  /** Song seconds the first piece plays to (a beat). */
  cutAt: number;
  /** Song second the second piece starts from (a beat on the same count of the bar). */
  resumeAt: number;
  /** Length of the result before trimming, seconds. */
  length: number;
}

/**
 * Where to join the song so it lasts `target` seconds: play [0, cutAt) then
 * [resumeAt, duration). Shorter songs repeat a stretch (resumeAt < cutAt).
 * Keeps two bars at the start and two at the end; null when no join fits.
 */
export function fitPlan(beats: readonly number[], duration: number, target: number, spectra: readonly Float32Array[]): FitPlan | null {
  const n = beats.length;
  if (n < BAR * 5) return null;
  const period = (beats[n - 1]! - beats[0]!) / (n - 1);
  const bar = period * BAR;
  let best: { cost: number; plan: FitPlan } | null = null;
  for (let a = BAR * 2; a < n - BAR * 2; a++) {
    for (let b = BAR; b < n - BAR * 2; b++) {
      if (a === b || (b - a) % BAR !== 0) continue;
      const length = beats[a]! + (duration - beats[b]!);
      // A little short is fine (the song ends a moment early); up to two bars long is trimmed and faded.
      if (length < target - period / 2 || length > target + bar * 2) continue;
      let d = 0;
      for (let k = -2; k <= 3; k++) d += distance(spectra[a + k], spectra[b + k]);
      const cost = d / 6 + (0.1 * Math.abs(length - target)) / bar;
      if (!best || cost < best.cost) best = { cost, plan: { cutAt: beats[a]!, resumeAt: beats[b]!, length } };
    }
  }
  return best?.plan ?? null;
}

/** Where the picture ends on the timeline, flicks (0 without picture). */
export function pictureEnd(view: ProjectView): number {
  let end = 0;
  for (const t of view.tracks) if (t.kind === "video") for (const c of t.clips) end = Math.max(end, c.start + c.duration);
  return end;
}

/** The pieces (media in-point, length in flicks) for a plan on a clip, trimmed to `target` seconds. */
export function fitPieces(clip: Pick<ClipView, "sourceIn">, plan: FitPlan, duration: number, target: number): [number, number][] {
  const first = Math.min(plan.cutAt, target);
  const rest = Math.max(0, Math.min(duration - plan.resumeAt, target - plan.cutAt));
  const out: [number, number][] = [[clip.sourceIn, secondsToFlicks(first)]];
  if (rest > 0.05) out.push([clip.sourceIn + secondsToFlicks(plan.resumeAt), secondsToFlicks(rest)]);
  return out;
}

export const useMusicFit = create<{ busy: boolean }>(() => ({ busy: false }));

/** Fit the selected music clip to end with the picture (one undo step). */
export async function fitMusicToVideo(): Promise<boolean> {
  const session = useProject.getState().session;
  if (!session || useMusicFit.getState().busy) return false;
  const view = session.view();
  const id = useSelection.getState().clip;
  const clip = view.tracks.flatMap((t) => t.clips).find((c) => c.id === id);
  const media = clip && view.media.find((m) => m.id === clip.media);
  if (!clip || !media?.hasAudio) {
    useProject.setState({ notice: "Select a music clip to fit it to the video" });
    return false;
  }
  const end = pictureEnd(view);
  const target = flicksToSeconds(end - clip.start);
  const duration = flicksToSeconds(clip.duration);
  if (end <= clip.start) {
    useProject.setState({ notice: "Nothing to fit to: the picture ends before this clip starts" });
    return false;
  }
  if (Math.abs(target - duration) < 0.1) {
    useProject.setState({ notice: "The music already ends with the picture" });
    return false;
  }
  useMusicFit.setState({ busy: true });
  useProject.setState({ notice: "Listening to the music…" });
  try {
    const { monoOf } = await import("./silences");
    const from = flicksToSeconds(clip.sourceIn);
    // The whole song after the in-point, so a short clip can grow into it too.
    const { mono, rate } = await monoOf(media.fingerprint, from, from + duration);
    const { times } = detectBeats(mono, rate);
    const plan = fitPlan(times, duration, target, beatSpectra(mono, rate, times));
    const fade = Math.round(FLICKS_PER_SECOND * 0.02);
    if (!plan) {
      if (target > duration) throw new Error("no steady beat to loop on, or the video is much longer than the song");
      // No usable beat: shorten with a fade at the end instead.
      session.remixClip(clip.id, [[clip.sourceIn, secondsToFlicks(target)]], fade, secondsToFlicks(Math.min(3, target / 4)), "Fit music");
      useProject.setState({ notice: "No steady beat found: the music now fades out with the picture" });
      return true;
    }
    const pieces = fitPieces(clip, plan, duration, target);
    const trimmed = plan.length > target + 0.05;
    session.remixClip(clip.id, pieces, fade, trimmed ? secondsToFlicks(Math.min(2, target / 4)) : 0, "Fit music");
    const verb = plan.resumeAt > plan.cutAt ? "cut" : "repeated";
    const secs = Math.abs(plan.resumeAt - plan.cutAt).toFixed(1);
    useProject.setState({ notice: `Music fitted: ${secs} s ${verb} on the beat at ${plan.cutAt.toFixed(1)} s${trimmed ? ", faded at the end" : ""}` });
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not fit the music: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  } finally {
    useMusicFit.setState({ busy: false });
  }
}
