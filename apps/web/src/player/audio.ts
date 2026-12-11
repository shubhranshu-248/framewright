import type { AudioBufferSink } from "mediabunny";
import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { fadeLevel } from "./resolve";

/**
 * Timeline audio on the Web Audio clock (P3-02). Audio is the master clock
 * (CLAUDE.md, ADR-001): the viewer asks heardTime() what the listener hears
 * now and shows the matching frame. Decoding runs a few seconds ahead of
 * the playhead and each decoded block is scheduled at its exact context
 * time, so long files never decode all at once.
 */
export interface AudioClip {
  mediaId: string;
  startSecs: number;
  sourceInSecs: number;
  durationSecs: number;
  /** Linear gain from the clip's volume. */
  gain: number;
  fadeInSecs: number;
  fadeOutSecs: number;
}

/** Clips that sound from `t0` on: audio tracks, plus the sound of video clips. */
export function audioClipsFrom(view: ProjectView, t0: number): AudioClip[] {
  const hasAudio = new Map(view.media.map((m) => [m.id, m.hasAudio]));
  const out: AudioClip[] = [];
  const anySolo = view.tracks.some((t) => t.solo);
  for (const track of view.tracks) {
    if (!trackHeard(track, anySolo)) continue;
    for (const c of track.clips) {
      if (!hasAudio.get(c.media)) continue;
      const startSecs = flicksToSeconds(c.start);
      const durationSecs = flicksToSeconds(c.duration);
      if (startSecs + durationSecs <= t0) continue;
      out.push({
        mediaId: c.media,
        startSecs,
        sourceInSecs: flicksToSeconds(c.sourceIn),
        durationSecs,
        gain: dbToGain((c.volumeMb ?? 0) / 100),
        fadeInSecs: flicksToSeconds(c.fadeIn ?? 0),
        fadeOutSecs: flicksToSeconds(c.fadeOut ?? 0),
      });
    }
  }
  return out;
}

/** A track is heard unless muted, or another track is soloed and it is not. */
export function trackHeard(track: { muted?: boolean; solo?: boolean }, anySolo: boolean): boolean {
  return !track.muted && (!anySolo || !!track.solo);
}

/** -60 dB and below is silence. */
export function dbToGain(db: number): number {
  return db <= -60 ? 0 : 10 ** (db / 20);
}

/**
 * Write a clip's volume and fades onto a gain parameter. `ctxAt(t)` maps
 * timeline seconds to context seconds; nothing is written before `from`
 * (the playhead when playback started). Shared by playback and export.
 */
export function automateClipGain(param: AudioParam, clip: AudioClip, ctxAt: (t: number) => number, from: number): void {
  const end = clip.startSecs + clip.durationSecs;
  const level = (t: number) => clip.gain * fadeLevel(clip.startSecs, clip.durationSecs, clip.fadeInSecs, clip.fadeOutSecs, t);
  const t0 = Math.max(from, clip.startSecs);
  param.setValueAtTime(level(t0), ctxAt(t0));
  const inEnd = clip.startSecs + clip.fadeInSecs;
  if (clip.fadeInSecs > 0 && inEnd > t0) param.linearRampToValueAtTime(level(inEnd), ctxAt(inEnd));
  const outStart = end - clip.fadeOutSecs;
  if (clip.fadeOutSecs > 0) {
    if (outStart > t0) param.setValueAtTime(level(outStart), ctxAt(outStart));
    param.linearRampToValueAtTime(0, ctxAt(end));
  }
}

export interface Slot {
  /** Context time to start at. */
  when: number;
  /** Seconds into the buffer to start from. */
  offset: number;
  /** Seconds of the buffer to play. */
  duration: number;
}

/**
 * Where a decoded block (source time `ts`, length `len`) of `clip` plays,
 * given playback began at timeline `t0` = context time `ctxStart`. Trims to
 * the clip's in/out points and skips what is already in the past.
 */
export function slotFor(clip: AudioClip, ts: number, len: number, t0: number, ctxStart: number, now: number): Slot | null {
  const srcIn = clip.sourceInSecs;
  const srcOut = clip.sourceInSecs + clip.durationSecs;
  let a = Math.max(ts, srcIn);
  const b = Math.min(ts + len, srcOut);
  // Timeline time of source time a: clip.start + (a - srcIn).
  let when = ctxStart + (clip.startSecs + (a - srcIn) - t0);
  if (when < now) {
    a += now - when;
    when = now;
  }
  if (b - a <= 1e-4) return null;
  return { when, offset: a - ts, duration: b - a };
}

const LOOKAHEAD_SECS = 2;
const PREROLL_SECS = 0.15;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private nodes = new Set<AudioBufferSourceNode>();
  private clipGains = new Set<GainNode>();
  private run = 0;
  private ctxStart = 0;
  private t0 = 0;

  /** Start sounding `clips` from timeline time `t0`. Must follow a user gesture. */
  async start(clips: AudioClip[], t0: number, sinkFor: (mediaId: string) => Promise<AudioBufferSink | null>): Promise<void> {
    this.stop();
    const run = ++this.run;
    // Until the context is running, the heard time holds at t0.
    this.t0 = t0;
    this.ctxStart = Number.POSITIVE_INFINITY;
    this.ctx ??= new AudioContext({ latencyHint: "interactive" });
    if (this.ctx.state === "suspended") await this.ctx.resume();
    if (!this.gain) {
      this.gain = this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
    }
    if (run !== this.run) return;
    this.ctxStart = this.ctx.currentTime + PREROLL_SECS;
    for (const clip of clips) void this.feed(run, clip, sinkFor);
  }

  /** Timeline time the listener hears now, or null when not playing. */
  heardTime(): number | null {
    const ctx = this.ctx;
    if (!ctx || this.run === 0) return null;
    const ts = ctx.getOutputTimestamp?.();
    const heard =
      ts && typeof ts.contextTime === "number" && typeof ts.performanceTime === "number" && ts.contextTime > 0
        ? ts.contextTime + (performance.now() - ts.performanceTime) / 1000
        : ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
    if (!Number.isFinite(this.ctxStart)) return this.t0;
    return this.t0 + Math.max(0, heard - this.ctxStart);
  }

  stop(): void {
    this.run = this.run === 0 ? 0 : this.run + 1;
    for (const n of this.nodes) {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    }
    this.nodes.clear();
    for (const g of this.clipGains) g.disconnect();
    this.clipGains.clear();
  }

  /** Playing state is "has a running schedule". */
  get active(): boolean {
    return this.nodes.size > 0;
  }

  dispose(): void {
    this.stop();
    void this.ctx?.close();
    this.ctx = null;
    this.gain = null;
  }

  private async feed(run: number, clip: AudioClip, sinkFor: (mediaId: string) => Promise<AudioBufferSink | null>) {
    const ctx = this.ctx!;
    const sink = await sinkFor(clip.mediaId);
    if (!sink || run !== this.run) return;
    // Volume and fades ride on one gain node per clip.
    const clipGain = ctx.createGain();
    clipGain.connect(this.gain!);
    this.clipGains.add(clipGain);
    automateClipGain(clipGain.gain, clip, (t) => this.ctxStart + (t - this.t0), this.t0);
    const fromSrc = clip.sourceInSecs + Math.max(0, this.t0 - clip.startSecs);
    const toSrc = clip.sourceInSecs + clip.durationSecs;
    const it = sink.buffers(fromSrc, toSrc);
    try {
      for await (const block of it) {
        if (run !== this.run) break;
        const slot = slotFor(clip, block.timestamp, block.duration, this.t0, this.ctxStart, ctx.currentTime);
        if (slot) {
          const node = ctx.createBufferSource();
          node.buffer = block.buffer;
          node.connect(clipGain);
          node.start(slot.when, slot.offset, slot.duration);
          node.onended = () => this.nodes.delete(node);
          this.nodes.add(node);
        }
        // Stay a few seconds ahead, no further.
        while (run === this.run && slot && slot.when - ctx.currentTime > LOOKAHEAD_SECS) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
    } finally {
      await it.return(undefined).catch(() => {});
    }
  }
}
