import { flicksToSeconds, secondsToFlicks, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { hasOwnSound } from "../player/sound";
import { create } from "zustand";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { playbackSource } from "./media-files";

/**
 * Remove pauses (8.5): the clip's sound is measured in short windows; the
 * quiet level is judged from the clip itself (a little above its quietest
 * stretches), and every pause longer than a breath is cut out with a small
 * margin kept either side, closing the gaps in one undo step.
 */

/** Window for loudness, seconds. */
const WIN = 0.02;

export interface PauseOptions {
  /** Shortest pause to remove, seconds. */
  minPause?: number;
  /** Sound kept either side of a pause, seconds. */
  keep?: number;
  /** Fixed quiet level in dBFS; judged from the clip when left out. */
  thresholdDb?: number;
}

/** Loudness in dBFS of each WIN-second window. */
export function windowLevels(mono: Float32Array, rate: number): Float32Array {
  const n = Math.max(1, Math.round(WIN * rate));
  const out = new Float32Array(Math.floor(mono.length / n));
  for (let w = 0; w < out.length; w++) {
    let sum = 0;
    for (let i = w * n; i < (w + 1) * n; i++) sum += mono[i]! * mono[i]!;
    out[w] = 10 * Math.log10(sum / n + 1e-12);
  }
  return out;
}

/** The quiet level for a clip: 6 dB above its quietest tenth, kept between -60 and -30 dBFS. */
export function quietLevel(levels: Float32Array): number {
  if (!levels.length) return -45;
  const sorted = Array.from(levels).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)]!;
  return Math.min(-30, Math.max(-60, floor + 6));
}

/** Pauses as [start, end] seconds from the start of the sound, margins already taken off. */
export function findPauses(levels: Float32Array, o: PauseOptions = {}): [number, number][] {
  const minPause = o.minPause ?? 0.6;
  const keep = o.keep ?? 0.15;
  const quiet = o.thresholdDb ?? quietLevel(levels);
  const out: [number, number][] = [];
  let from = -1;
  for (let w = 0; w <= levels.length; w++) {
    const silent = w < levels.length && levels[w]! < quiet;
    if (silent && from < 0) from = w;
    if (!silent && from >= 0) {
      const a = from * WIN;
      const b = w * WIN;
      // Pauses at the very start or end lose their margin on that side only.
      const s = from === 0 ? 0 : a + keep;
      const e = w === levels.length ? b : b - keep;
      if (b - a >= minPause && e - s > 0.05) out.push([s, e]);
      from = -1;
    }
  }
  return out;
}

export const useSilences = create<{ busy: boolean }>(() => ({ busy: false }));

function selectedSoundClip(view: ProjectView): ClipView | null {
  const sel = useSelection.getState();
  const id = sel.clip ?? sel.clips[0];
  const sound = hasOwnSound(view);
  for (const t of view.tracks) {
    const c = t.clips.find((x) => x.id === id);
    if (c && sound(c)) return c;
  }
  return null;
}

/** Decode a clip's sound between two media times as one mono signal. */
export async function monoOf(fingerprint: string, from: number, to: number): Promise<{ mono: Float32Array; rate: number }> {
  const src = await playbackSource(fingerprint);
  if (!src) throw new Error("the file is offline");
  const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  if (!track || !(await track.canDecode())) throw new Error("the sound cannot be decoded");
  const rate = track.sampleRate;
  const mono = new Float32Array(Math.ceil((to - from) * rate));
  for await (const b of new AudioBufferSink(track).buffers(from, to)) {
    const at = Math.round((b.timestamp - from) * rate);
    const chans = b.buffer.numberOfChannels;
    for (let ch = 0; ch < chans; ch++) {
      const d = b.buffer.getChannelData(ch);
      for (let i = 0; i < d.length; i++) {
        const k = at + i;
        if (k >= 0 && k < mono.length) mono[k] = mono[k]! + d[i]! / chans;
      }
    }
  }
  return { mono, rate };
}

/** How much faster pauses play with "Speed up pauses" (thousandths). */
export const PAUSE_SPEED = 4000;

/** Cut the pauses out of the selected clip and close the gaps (one undo step). */
export function removePausesFromSelected(o: PauseOptions = {}): Promise<number> {
  return fixPausesInSelected("cut", o);
}

/**
 * Play the selected clip's pauses PAUSE_SPEED faster instead of cutting
 * them: the pace picks up but no moment (or gesture) is lost. One undo step.
 */
export function speedUpPausesInSelected(o: PauseOptions = {}): Promise<number> {
  return fixPausesInSelected("speed", o);
}

async function fixPausesInSelected(mode: "cut" | "speed", o: PauseOptions): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useSilences.getState().busy) return 0;
  const view = session.view();
  const c = selectedSoundClip(view);
  const media = c && view.media.find((m) => m.id === c.media);
  if (!c || !media) {
    useProject.setState({ notice: `Select a clip with speech to ${mode === "cut" ? "remove" : "speed up"} its pauses` });
    return 0;
  }
  const speed = (c.speed ?? 1000) / 1000;
  const vFrom = flicksToSeconds(c.sourceIn);
  const span = flicksToSeconds(c.duration) * speed;
  // A reversed clip's source times count back from the end of the file:
  // read the real stretch and mirror the pauses.
  const total = flicksToSeconds(media.duration);
  const from = c.reversed ? total - vFrom - span : vFrom;
  const to = from + span;
  useSilences.setState({ busy: true });
  useProject.setState({ notice: "Listening for pauses…" });
  try {
    const { mono, rate } = await monoOf(media.fingerprint, from, to);
    const found = findPauses(windowLevels(mono, rate), o);
    const pauses = c.reversed ? found.map(([a, b]) => [span - b, span - a] as [number, number]) : found;
    const now = session.view().tracks.flatMap((t) => t.clips).find((x) => x.id === c.id);
    if (!now || now.start !== c.start || now.sourceIn !== c.sourceIn || now.duration !== c.duration) {
      useProject.setState({ notice: "The clip changed while listening; try again" });
      return 0;
    }
    const start = flicksToSeconds(c.start);
    const ranges = pauses.map(([a, b]) => [secondsToFlicks(start + a / speed), secondsToFlicks(start + b / speed)] as const);
    if (!ranges.length) {
      useProject.setState({ notice: `No pauses long enough to ${mode === "cut" ? "remove" : "speed up"}` });
      return 0;
    }
    const n = `${ranges.length} pause${ranges.length === 1 ? "" : "s"}`;
    if (mode === "speed") {
      if ((c.speed ?? 1000) * PAUSE_SPEED > 10_000 * 1000) {
        useProject.setState({ notice: "This clip is already too fast to speed up its pauses" });
        return 0;
      }
      const saved = flicksToSeconds(session.speedUpRanges(c.id, ranges, PAUSE_SPEED, "Speed up pauses"));
      useProject.setState({ notice: `Sped up ${n} ${PAUSE_SPEED / 1000}× (${saved.toFixed(1)} s shorter)` });
      return ranges.length;
    }
    const removed = flicksToSeconds(session.cutRanges(c.id, ranges));
    useProject.setState({ notice: `Removed ${n} (${removed.toFixed(1)} s)` });
    return ranges.length;
  } catch (err) {
    useProject.setState({ notice: `Could not ${mode === "cut" ? "remove" : "speed up"} pauses: ${err instanceof Error ? err.message : String(err)}` });
    return 0;
  } finally {
    useSilences.setState({ busy: false });
  }
}
