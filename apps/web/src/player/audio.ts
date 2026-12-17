import type { AudioBufferSink } from "mediabunny";
import { playPlan, voiceChain } from "./voice";
import { flicksToSeconds, type KeyEase, type ProjectView } from "@framewright/engine-wasm";
import { eased } from "./easing";
import { timelineAt } from "./keyframes";
import { keepPitch, type Block } from "./stretch";
import { fadeLevel, speedOf } from "./resolve";
import { CLEAN, cleanNode, deEssNode, loadClean } from "./clean";
import { REVERB_WET, limiterCurve, roomImpulse } from "./deess";
import { reverseSound } from "./reverse";
import { flattenView } from "./compound";

/**
 * Timeline audio on the Web Audio clock (P3-02). Audio is the master clock
 * (ADR-001): the viewer asks heardTime() what the listener hears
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
  /** The track it plays on, and that track's fader as linear gain. */
  trackId: string;
  trackGain: number;
  /** The clip's own processing, before its pan and track; omitted = none. */
  clipFx?: TrackFx;
  /** Stereo position of the clip and of its track, -1 (left) to 1 (right); omitted = centre. */
  pan?: number;
  trackPan?: number;
  /** Pan keyframes at timeline seconds, -1..1; they replace `pan` when present. */
  panKeys?: { t: number; v: number; ease?: KeyEase }[];
  /** The track's EQ (millibels: low shelf, mid, high shelf) and compressor. */
  trackFx?: TrackFx;
  /** Source seconds per timeline second. */
  speed: number;
  /** Time-stretch so the pitch stays put; otherwise the pitch follows the speed, like tape. */
  keepPitch?: boolean;
  /** Voice effect (see voice.ts); omitted = none. */
  voice?: string;
  /** Volume keyframes at timeline seconds, in millibels; they replace `gain` when present. */
  volumeKeys?: { t: number; mb: number; ease?: KeyEase }[];
  /** Plays backwards: source times count from the end of the media, `mediaSecs` long. */
  reversed?: boolean;
  mediaSecs?: number;
  /** The mix bus the track plays into; omitted = the master. */
  outBus?: MixBusSpec;
  /** A mix bus the track also feeds after its fader, at `sendGain`. */
  sendBus?: MixBusSpec;
  sendGain?: number;
}

/** A mix bus as the mixer needs it: fader as linear gain (0 when muted) and processing. */
export interface MixBusSpec {
  id: string;
  gain: number;
  fx: TrackFx;
}

/** The mix buses of a view, by id, ready for the mixer. */
export function mixBusSpecs(view: ProjectView): Map<string, MixBusSpec> {
  return new Map(
    (view.mixBuses ?? []).map((b) => [
      b.id,
      {
        id: b.id,
        gain: b.muted ? 0 : dbToGain(b.volumeMb / 100),
        fx: { eq: b.eq, compressor: b.compressor, clean: b.clean, deEss: b.deEss, reverb: b.reverb, limiter: b.limiter },
      },
    ]),
  );
}

/** A clip's sound between two source times, in source order (backwards for a reversed clip). */
export function clipBuffers(sink: Pick<AudioBufferSink, "buffers">, clip: Pick<AudioClip, "reversed" | "mediaSecs">, from: number, to: number): AsyncGenerator<Block> {
  if (clip.reversed) return reverseSound((a, b) => sink.buffers(a, b), clip.mediaSecs ?? 0, from, to);
  return sink.buffers(from, to);
}

/** Clips that sound from `t0` on: audio tracks, plus the sound of video clips. */
/**
 * What the sound schedule depends on, minus what the mixer changes live
 * (track faders, pan, EQ): when this changes during playback the schedule
 * is out of date and has to be built again.
 */
export function audioSignature(view: ProjectView): string {
  return JSON.stringify(audioClipsFrom(view, 0).map(({ trackGain: _g, trackPan: _p, trackFx: _f, ...rest }) => rest));
}

export function audioClipsFrom(full: ProjectView, t0: number): AudioClip[] {
  const view = flattenView(full);
  const hasAudio = new Map(view.media.map((m) => [m.id, m.hasAudio]));
  const mediaSecs = new Map(view.media.map((m) => [m.id, flicksToSeconds(m.duration)]));
  const out: AudioClip[] = [];
  const anySolo = view.tracks.some((t) => t.solo);
  const buses = mixBusSpecs(view);
  for (const track of view.tracks) {
    if (!trackHeard(track, anySolo)) continue;
    const outBus = track.outBus ? buses.get(track.outBus) : undefined;
    const sendBus = track.sendBus && track.sendBus !== track.outBus ? buses.get(track.sendBus) : undefined;
    const clips = [...track.clips].sort((a, b) => a.start - b.start);
    clips.forEach((c, i) => {
      if (!hasAudio.get(c.media) || c.freeze || c.silent || c.muted) return;
      const prev = clips[i - 1];
      const next = clips[i + 1];
      const startSecs = flicksToSeconds(c.start);
      const sourceInSecs = flicksToSeconds(c.sourceIn);
      let durationSecs = flicksToSeconds(c.duration);
      const speed = speedOf(c);
      let fadeInSecs = flicksToSeconds(c.fadeIn ?? 0);
      let fadeOutSecs = flicksToSeconds(c.fadeOut ?? 0);
      // A dissolve into this clip is a crossfade for its sound too: it fades
      // in over the dissolve while the clip before carries on and fades out.
      const dissolveIn = prev && prev.start + prev.duration === c.start ? flicksToSeconds(c.dissolve ?? 0) : 0;
      if (dissolveIn > 0) fadeInSecs = Math.max(fadeInSecs, dissolveIn);
      const tail = next && c.start + c.duration === next.start ? flicksToSeconds(next.dissolve ?? 0) : 0;
      if (tail > 0) {
        const spare = Math.max(0, (mediaSecs.get(c.media) ?? 0) - sourceInSecs - durationSecs * speed) / speed;
        const extra = Math.min(tail, spare);
        // With no media left to run on, fade out before the cut instead.
        fadeOutSecs = extra > 1e-3 ? extra : Math.max(fadeOutSecs, Math.min(tail, durationSecs));
        durationSecs += extra > 1e-3 ? extra : 0;
      }
      if (startSecs + durationSecs <= t0) return;
      out.push({
        mediaId: c.media,
        startSecs,
        sourceInSecs,
        durationSecs,
        gain: dbToGain((c.volumeMb ?? 0) / 100),
        fadeInSecs,
        fadeOutSecs,
        trackId: track.id,
        trackGain: dbToGain((track.volumeMb ?? 0) / 100),
        ...(c.pan ? { pan: c.pan / 100 } : {}),
        ...(c.soundFx ? { clipFx: { ...c.soundFx } } : {}),
        ...(track.pan ? { trackPan: track.pan / 100 } : {}),
        trackFx: { eq: track.eq ?? [0, 0, 0], compressor: !!track.compressor, clean: !!track.clean, deEss: !!track.deEss, reverb: !!track.reverb, limiter: !!track.limiter },
        speed,
        keepPitch: speed !== 1 && c.keepPitch !== false,
        ...(c.voice ? { voice: c.voice } : {}),
        ...(c.reversed ? { reversed: true, mediaSecs: mediaSecs.get(c.media) ?? 0 } : {}),
        ...(outBus ? { outBus } : {}),
        ...(sendBus ? { sendBus, sendGain: dbToGain((track.sendMb ?? 0) / 100) } : {}),
        ...(c.panKeys?.length ? { panKeys: c.panKeys.map((k) => ({ t: timelineAt(c, k.at), v: k.value / 100, ...(k.ease && k.ease !== "linear" ? { ease: k.ease } : {}) })) } : {}),
        ...(c.volumeKeys?.length ? { volumeKeys: c.volumeKeys.map((k) => ({ t: timelineAt(c, k.at), mb: k.value, ...(k.ease && k.ease !== "linear" ? { ease: k.ease } : {}) })) } : {}),
      });
    });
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
  if (clip.volumeKeys?.length) return automateKeyedGain(param, clip, ctxAt, from);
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

/** Steps between two volume keys: dB moves in a straight line, so gain bends; 20 ms segments follow it closely. */
const KEY_STEP_SECS = 0.02;

function automateKeyedGain(param: AudioParam, clip: AudioClip, ctxAt: (t: number) => number, from: number): void {
  const keys = clip.volumeKeys!;
  const end = clip.startSecs + clip.durationSecs;
  const t0 = Math.max(from, clip.startSecs);
  if (t0 >= end) return;
  const level = (t: number) =>
    gainOfKeys(keys, t) * fadeLevel(clip.startSecs, clip.durationSecs, clip.fadeInSecs, clip.fadeOutSecs, t);
  const points = new Set<number>([t0, end]);
  if (clip.fadeInSecs > 0) points.add(clip.startSecs + clip.fadeInSecs);
  if (clip.fadeOutSecs > 0) points.add(end - clip.fadeOutSecs);
  for (let i = 0; i < keys.length; i++) {
    const a = keys[i]!;
    const b = keys[i + 1];
    points.add(a.t);
    if (b && b.mb !== a.mb) for (let t = a.t + KEY_STEP_SECS; t < b.t; t += KEY_STEP_SECS) points.add(t);
  }
  const times = [...points].filter((t) => t >= t0 && t <= end).sort((a, b) => a - b);
  param.setValueAtTime(level(times[0]!), ctxAt(times[0]!));
  for (const t of times.slice(1)) param.linearRampToValueAtTime(t === end && clip.fadeOutSecs > 0 ? 0 : level(t), ctxAt(t));
}

/** Volume keys (timeline seconds, millibels) as linear gain at `t`: dB eased between keys (a straight line by default). */
export function gainOfKeys(keys: readonly { t: number; mb: number; ease?: KeyEase }[], t: number): number {
  if (t <= keys[0]!.t) return dbToGain(keys[0]!.mb / 100);
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i]!;
    if (t <= b.t) {
      const a = keys[i - 1]!;
      const f = b.t > a.t ? Math.min(1, eased(a.ease, (t - a.t) / (b.t - a.t))) : 1;
      return dbToGain((a.mb + (b.mb - a.mb) * f) / 100);
    }
  }
  return dbToGain(keys[keys.length - 1]!.mb / 100);
}

/** Pan keys (timeline seconds, -1..1) at `t`, eased between keys. */
export function panOfKeys(keys: readonly { t: number; v: number; ease?: KeyEase }[], t: number): number {
  if (t <= keys[0]!.t) return keys[0]!.v;
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i]!;
    if (t <= b.t) {
      const a = keys[i - 1]!;
      const f = b.t > a.t ? Math.min(1, eased(a.ease, (t - a.t) / (b.t - a.t))) : 1;
      return a.v + (b.v - a.v) * f;
    }
  }
  return keys[keys.length - 1]!.v;
}

/** Write a clip's pan keys onto a panner's `pan`, from `from` to the clip's end, in 20 ms steps between keys. */
export function automateClipPan(param: AudioParam, clip: Pick<AudioClip, "panKeys" | "startSecs" | "durationSecs">, ctxAt: (t: number) => number, from: number): void {
  const keys = clip.panKeys;
  if (!keys?.length) return;
  const end = clip.startSecs + clip.durationSecs;
  const t0 = Math.max(from, clip.startSecs);
  if (t0 >= end) return;
  const points = new Set<number>([t0, end]);
  for (let i = 0; i < keys.length; i++) {
    const a = keys[i]!;
    const b = keys[i + 1];
    points.add(a.t);
    if (b && b.v !== a.v) for (let t = a.t + KEY_STEP_SECS; t < b.t; t += KEY_STEP_SECS) points.add(t);
  }
  const times = [...points].filter((t) => t >= t0 && t <= end).sort((a, b) => a - b);
  param.setValueAtTime(panOfKeys(keys, times[0]!), ctxAt(times[0]!));
  for (const t of times.slice(1)) param.linearRampToValueAtTime(panOfKeys(keys, t), ctxAt(t));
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
  const speed = clip.speed ?? 1;
  const srcOut = clip.sourceInSecs + clip.durationSecs * speed;
  let a = Math.max(ts, srcIn);
  const b = Math.min(ts + len, srcOut);
  // Timeline time of source time a: clip.start + (a - srcIn) / speed.
  let when = ctxStart + (clip.startSecs + (a - srcIn) / speed - t0);
  if (when < now) {
    a += (now - when) * speed;
    when = now;
  }
  if (b - a <= 1e-4) return null;
  return { when, offset: a - ts, duration: b - a };
}

const LOOKAHEAD_SECS = 2;
const PREROLL_SECS = 0.15;

/** Length of the sound a scrub plays at each new playhead spot, and the shortest gap between two. */
export const SCRUB_SECS = 0.08;
export const SCRUB_GAP_MS = 45;
/** Fade at both ends of a scrub snippet so it does not click. */
const SCRUB_FADE_SECS = 0.006;

/** The clips heard at timeline time `t`, each with the source span a scrub of `secs` plays. */
export function scrubSpans(clips: readonly AudioClip[], t: number, secs = SCRUB_SECS): { clip: AudioClip; from: number; to: number }[] {
  const out: { clip: AudioClip; from: number; to: number }[] = [];
  for (const clip of clips) {
    if (t < clip.startSecs || t >= clip.startSecs + clip.durationSecs) continue;
    const speed = clip.speed ?? 1;
    const from = clip.sourceInSecs + (t - clip.startSecs) * speed;
    const end = clip.sourceInSecs + clip.durationSecs * speed;
    const to = Math.min(end, from + secs * speed);
    if (to - from > 1e-4) out.push({ clip, from, to });
  }
  return out;
}

/** Peak level of a stereo signal in dBFS, left and right; -Infinity is silence. */
export type StereoPeak = [number, number];

/** Peak of a block of samples in dBFS. */
export function peakDb(samples: Float32Array): number {
  let m = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]!);
    if (v > m) m = v;
  }
  return m > 0 ? 20 * Math.log10(m) : Number.NEGATIVE_INFINITY;
}

export interface TrackFx {
  eq: [number, number, number];
  compressor: boolean;
  /** Rumble cut and noise gate (see clean.ts). */
  clean?: boolean;
  /** Tames sharp "s" sounds (see deess.ts). */
  deEss?: boolean;
  /** A little room around the sound. */
  reverb?: boolean;
  /** Holds peaks under -1 dBFS. */
  limiter?: boolean;
}

/** EQ band corner and centre frequencies, Hz. */
export const EQ_BANDS = { low: 120, mid: 1000, high: 8000 } as const;

/**
 * Track processing, all in the bus before its fader: clean-up (rumble cut,
 * then the noise gate when its worklet is loaded), three EQ bands, the
 * de-esser, a compressor, a reverb send and a limiter. Switched-off stages
 * pass sound unchanged, so switching one on while playing needs no
 * rewiring (the reverb's room is only built the first time it is wanted).
 */
interface Fx {
  input: AudioNode;
  rumble: BiquadFilterNode;
  gate: AudioWorkletNode | null;
  bands: [BiquadFilterNode, BiquadFilterNode, BiquadFilterNode];
  deEss: AudioWorkletNode | null;
  comp: DynamicsCompressorNode;
  /** Where the dry sound and the reverb meet, in front of the limiter. */
  sum: GainNode;
  wet: GainNode;
  verb: ConvolverNode | null;
  limiter: DynamicsCompressorNode;
  /** Peak catcher after the limiter's compressor, wired in only while the limiter is on. */
  shaper: WaveShaperNode | null;
  to: AudioNode;
}

function makeFx(ctx: BaseAudioContext, to: AudioNode, fx: TrackFx | undefined): Fx {
  const kinds: BiquadFilterType[] = ["lowshelf", "peaking", "highshelf"];
  const freqs = [EQ_BANDS.low, EQ_BANDS.mid, EQ_BANDS.high];
  const bands = kinds.map((type, i) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = freqs[i]!;
    if (type === "peaking") b.Q.value = 0.9;
    return b;
  }) as Fx["bands"];
  const comp = ctx.createDynamicsCompressor();
  const rumble = ctx.createBiquadFilter();
  rumble.type = "highpass";
  rumble.Q.value = 0.7;
  const gate = cleanNode(ctx);
  if (gate) {
    rumble.connect(gate);
    gate.connect(bands[0]);
  } else rumble.connect(bands[0]);
  bands[0].connect(bands[1]);
  bands[1].connect(bands[2]);
  const deEss = deEssNode(ctx);
  if (deEss) {
    bands[2].connect(deEss);
    deEss.connect(comp);
  } else bands[2].connect(comp);
  const sum = ctx.createGain();
  const wet = ctx.createGain();
  wet.gain.value = 0;
  wet.connect(sum);
  comp.connect(sum);
  const limiter = ctx.createDynamicsCompressor();
  sum.connect(limiter);
  limiter.connect(to);
  const out: Fx = { input: rumble, rumble, gate, bands, deEss, comp, sum, wet, verb: null, limiter, shaper: null, to };
  applyFx(out, fx, null);
  return out;
}

/** Build the reverb's room the first time a track asks for it. */
function ensureVerb(f: Fx, ctx: BaseAudioContext): void {
  if (f.verb) return;
  const [l, r] = roomImpulse(ctx.sampleRate);
  const buf = ctx.createBuffer(2, l.length, ctx.sampleRate);
  buf.copyToChannel(l, 0);
  buf.copyToChannel(r, 1);
  const verb = ctx.createConvolver();
  verb.buffer = buf;
  f.comp.connect(verb);
  verb.connect(f.wet);
  f.verb = verb;
}

/** Set EQ gains and the compressor; with `ctx`, glide so a change while playing does not click. */
function applyFx(f: Fx, fx: TrackFx | undefined, ctx: BaseAudioContext | null): void {
  const eq = fx?.eq ?? [0, 0, 0];
  const set = (p: AudioParam, v: number) => (ctx ? p.setTargetAtTime(v, ctx.currentTime, 0.02) : (p.value = v));
  f.bands.forEach((b, i) => set(b.gain, eq[i]! / 100));
  // Off, the high-pass sits at 5 Hz, below anything heard.
  set(f.rumble.frequency, fx?.clean ? CLEAN.rumbleHz : 5);
  const on = f.gate?.parameters.get("on");
  if (on) on.value = fx?.clean ? 1 : 0;
  // Off is ratio 1 above a 0 dB threshold: the signal passes unchanged (and every
  // track keeps the same small look-ahead delay, so tracks stay in sync).
  const comp = !!fx?.compressor;
  set(f.comp.threshold, comp ? -24 : 0);
  set(f.comp.ratio, comp ? 4 : 1);
  set(f.comp.knee, comp ? 6 : 0);
  f.comp.attack.value = 0.005;
  f.comp.release.value = 0.2;
  const de = f.deEss?.parameters.get("on");
  if (de) de.value = fx?.deEss ? 1 : 0;
  if (fx?.reverb) ensureVerb(f, f.wet.context);
  set(f.wet.gain, fx?.reverb ? REVERB_WET : 0);
  // Like the compressor: off is ratio 1 above 0 dB, so every track keeps the same delay.
  const lim = !!fx?.limiter;
  set(f.limiter.threshold, lim ? -2 : 0);
  set(f.limiter.ratio, lim ? 20 : 1);
  set(f.limiter.knee, 0);
  f.limiter.attack.value = 0.001;
  f.limiter.release.value = 0.1;
  if (lim !== !!f.shaper) {
    f.limiter.disconnect();
    if (lim) {
      const shaper = f.limiter.context.createWaveShaper();
      shaper.curve = limiterCurve();
      f.limiter.connect(shaper);
      shaper.connect(f.to);
      f.shaper = shaper;
    } else {
      f.shaper!.disconnect();
      f.shaper = null;
      f.limiter.connect(f.to);
    }
  }
}

/** A gain stage with a stereo meter tapped after it, fed through the track's processing. */
interface Bus {
  input: AudioNode;
  fx: Fx | null;
  gain: GainNode;
  meters: [AnalyserNode, AnalyserNode];
  split: ChannelSplitterNode;
  /** Where the fader feeds ("" = the master), and the send's bus and gain stage. */
  out: string;
  sendTo: string;
  send: GainNode | null;
  /** The track's stereo position, first in its chain. */
  panner?: StereoPannerNode;
}

function makeBus(
  ctx: BaseAudioContext,
  to: AudioNode,
  level: number,
  metered: boolean,
  fx?: TrackFx,
  pan?: number,
): Bus | { input: AudioNode; gain: GainNode } {
  const gain = ctx.createGain();
  // Mono sources sound in both ears and show on both meters.
  gain.channelCount = 2;
  gain.channelCountMode = "explicit";
  gain.channelInterpretation = "speakers";
  gain.gain.value = level;
  gain.connect(to);
  const chain = fx ? makeFx(ctx, gain, fx) : null;
  let input: AudioNode = chain?.input ?? gain;
  let panner: StereoPannerNode | undefined;
  if (pan !== undefined) {
    panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(input);
    input = panner;
  }
  if (!metered) return { input, gain };
  const split = ctx.createChannelSplitter(2);
  gain.connect(split);
  const meters = [0, 1].map((ch) => {
    const a = ctx.createAnalyser();
    a.fftSize = 2048;
    split.connect(a, ch);
    return a;
  }) as [AnalyserNode, AnalyserNode];
  return { input, fx: chain, gain, meters, split, out: "", sendTo: "", send: null, ...(panner ? { panner } : {}) };
}

/** Point a bus's fader at `to` (and its meter), and its send at `send` when given. */
function rewire(b: Bus, to: AudioNode, out: string, send: { node: AudioNode; id: string; gain: number } | null): void {
  b.gain.disconnect();
  b.gain.connect(to);
  b.gain.connect(b.split);
  b.out = out;
  b.send?.disconnect();
  b.send = null;
  b.sendTo = "";
  if (send) {
    const g = b.gain.context.createGain();
    g.gain.value = send.gain;
    b.gain.connect(g);
    g.connect(send.node);
    b.send = g;
    b.sendTo = send.id;
  }
}

function readMeter(b: Bus, scratch: Float32Array<ArrayBuffer>): StereoPeak {
  return b.meters.map((a) => {
    a.getFloatTimeDomainData(scratch);
    return peakDb(scratch);
  }) as StereoPeak;
}

/**
 * Send a clip's gain stage to `to`: through the clip's own processing when
 * it has some, then a stereo panner when it is panned. Returns the nodes
 * made, to disconnect later.
 */
export function clipOut(
  ctx: BaseAudioContext,
  gain: AudioNode,
  clip: Pick<AudioClip, "pan" | "clipFx"> & Partial<Pick<AudioClip, "panKeys" | "startSecs" | "durationSecs" | "voice">>,
  to: AudioNode,
  at?: { ctxAt: (t: number) => number; from: number },
): AudioNode[] {
  const made: AudioNode[] = [];
  let out = to;
  if (clip.pan || clip.panKeys?.length) {
    const p = ctx.createStereoPanner();
    p.pan.value = clip.pan ?? 0;
    if (clip.panKeys?.length && at) automateClipPan(p.pan, { panKeys: clip.panKeys, startSecs: clip.startSecs ?? 0, durationSecs: clip.durationSecs ?? 0 }, at.ctxAt, at.from);
    p.connect(out);
    made.push(p);
    out = p;
  }
  if (clip.clipFx) {
    const fx = makeFx(ctx, out, clip.clipFx);
    made.push(fx.input);
    out = fx.input;
  }
  const voice = voiceChain(ctx, clip.voice, out);
  if (voice) {
    made.push(...voice.nodes);
    out = voice.input;
  }
  gain.connect(out);
  return made;
}

/**
 * Route each clip through its track's EQ, compressor and fader into its mix
 * bus or `to`, with its send, and each mix bus through its own processing
 * and fader into `to` (offline export mix).
 */
export function trackBuses(ctx: BaseAudioContext, to: AudioNode, clips: readonly AudioClip[]): Map<string, AudioNode> {
  const mix = new Map<string, AudioNode>();
  const mixInput = (b: MixBusSpec) => {
    let n = mix.get(b.id);
    if (!n) {
      n = makeBus(ctx, to, b.gain, false, b.fx).input;
      mix.set(b.id, n);
    }
    return n;
  };
  const buses = new Map<string, AudioNode>();
  for (const c of clips) {
    if (buses.has(c.trackId)) continue;
    const bus = makeBus(ctx, c.outBus ? mixInput(c.outBus) : to, c.trackGain, false, c.trackFx ?? { eq: [0, 0, 0], compressor: false }, c.trackPan ?? 0);
    if (c.sendBus) {
      const send = ctx.createGain();
      send.gain.value = c.sendGain ?? 1;
      bus.gain.connect(send);
      send.connect(mixInput(c.sendBus));
    }
    buses.set(c.trackId, bus.input);
  }
  return buses;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private master: Bus | null = null;
  private buses = new Map<string, Bus>();
  private mixBuses = new Map<string, Bus>();
  private scratch = new Float32Array(2048);
  private nodes = new Set<AudioBufferSourceNode>();
  private clipGains = new Set<AudioNode>();
  private run = 0;
  private ctxStart = 0;
  private t0 = 0;
  private scrubNodes = new Set<AudioBufferSourceNode>();
  private scrubRun = 0;
  private lastScrub = Number.NEGATIVE_INFINITY;

  /** Start sounding `clips` from timeline time `t0`. Must follow a user gesture. */
  async start(clips: AudioClip[], t0: number, sinkFor: (mediaId: string) => Promise<AudioBufferSink | null>): Promise<void> {
    this.stop();
    const run = ++this.run;
    // Until the context is running, the heard time holds at t0.
    this.t0 = t0;
    this.ctxStart = Number.POSITIVE_INFINITY;
    this.ctx ??= new AudioContext({ latencyHint: "interactive" });
    if (this.ctx.state === "suspended") await this.ctx.resume();
    await loadClean(this.ctx);
    if (!this.gain) {
      this.master = makeBus(this.ctx, this.ctx.destination, 1, true) as Bus;
      this.gain = this.master.gain;
    }
    for (const c of clips) this.bus(c.trackId, c.trackGain, c.trackFx, c);
    if (run !== this.run) return;
    this.ctxStart = this.ctx.currentTime + PREROLL_SECS;
    for (const clip of clips) void this.feed(run, clip, sinkFor);
  }

  /**
   * Play a moment of sound at timeline time `t`, for scrubbing: dragging the
   * playhead or stepping frames lets you hear where you are. Snippets come
   * at most every SCRUB_GAP_MS; nothing happens while playing.
   */
  async scrub(clips: AudioClip[], t: number, sinkFor: (mediaId: string) => Promise<AudioBufferSink | null>, wallMs = performance.now()): Promise<void> {
    if (this.nodes.size > 0 || wallMs - this.lastScrub < SCRUB_GAP_MS) return;
    const spans = scrubSpans(clips, t);
    if (spans.length === 0) return;
    this.lastScrub = wallMs;
    const run = ++this.scrubRun;
    this.ctx ??= new AudioContext({ latencyHint: "interactive" });
    if (this.ctx.state === "suspended") await this.ctx.resume().catch(() => {});
    if (this.ctx.state !== "running") return;
    await loadClean(this.ctx);
    if (!this.gain) {
      this.master = makeBus(this.ctx, this.ctx.destination, 1, true) as Bus;
      this.gain = this.master.gain;
    }
    // The last snippet stops where the new one starts.
    for (const n of this.scrubNodes) {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    }
    this.scrubNodes.clear();
    for (const span of spans) void this.scrubClip(run, span, t, sinkFor);
  }

  private async scrubClip(run: number, span: { clip: AudioClip; from: number; to: number }, t: number, sinkFor: (mediaId: string) => Promise<AudioBufferSink | null>) {
    const { clip, from, to } = span;
    const sink = await sinkFor(clip.mediaId);
    const ctx = this.ctx;
    if (!sink || !ctx || run !== this.scrubRun || this.nodes.size > 0) return;
    const at = ctx.currentTime + 0.005;
    const end = at + (to - from) / (clip.speed ?? 1);
    const env = ctx.createGain();
    const level = clip.volumeKeys?.length ? gainOfKeys(clip.volumeKeys, t) : clip.gain;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + SCRUB_FADE_SECS);
    env.gain.setValueAtTime(level, Math.max(at + SCRUB_FADE_SECS, end - SCRUB_FADE_SECS));
    env.gain.linearRampToValueAtTime(0, end);
    env.connect(this.bus(clip.trackId, clip.trackGain, clip.trackFx, clip).input);
    const it = clipBuffers(sink, clip, from, to);
    try {
      for await (const block of it) {
        if (run !== this.scrubRun) break;
        const slot = slotFor(clip, block.timestamp, block.duration, t, at, ctx.currentTime);
        if (!slot || slot.when >= end) continue;
        const node = ctx.createBufferSource();
        node.buffer = block.buffer;
        node.playbackRate.value = clip.speed ?? 1;
        node.connect(env);
        node.start(slot.when, slot.offset, Math.min(slot.duration, (end - slot.when) * (clip.speed ?? 1)));
        node.onended = () => {
          this.scrubNodes.delete(node);
          if (this.scrubNodes.size === 0) env.disconnect();
        };
        this.scrubNodes.add(node);
      }
    } finally {
      await it.return(undefined).catch(() => {});
    }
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
    this.master = null;
    this.buses.clear();
    this.mixBuses.clear();
  }

  /** A mix bus into the master, made or brought up to date. */
  private mixBus(spec: MixBusSpec): Bus {
    let b = this.mixBuses.get(spec.id);
    if (!b) {
      b = makeBus(this.ctx!, this.gain!, spec.gain, true, spec.fx) as Bus;
      this.mixBuses.set(spec.id, b);
    } else {
      b.gain.gain.value = spec.gain;
      if (b.fx) applyFx(b.fx, spec.fx, null);
    }
    return b;
  }

  private bus(trackId: string, level: number, fx?: TrackFx, route?: Pick<AudioClip, "outBus" | "sendBus" | "sendGain" | "trackPan">): Bus {
    let b = this.buses.get(trackId);
    if (!b) {
      b = makeBus(this.ctx!, this.gain!, level, true, fx ?? { eq: [0, 0, 0], compressor: false }, route?.trackPan ?? 0) as Bus;
      this.buses.set(trackId, b);
    } else {
      b.gain.gain.value = level;
      if (b.fx && fx) applyFx(b.fx, fx, null);
      if (b.panner) b.panner.pan.value = route?.trackPan ?? 0;
    }
    if (route) {
      const out = route.outBus ? this.mixBus(route.outBus) : null;
      const send = route.sendBus ? this.mixBus(route.sendBus) : null;
      if (b.out !== (route.outBus?.id ?? "") || b.sendTo !== (route.sendBus?.id ?? "")) {
        rewire(b, out?.input ?? this.gain!, route.outBus?.id ?? "", send ? { node: send.input, id: route.sendBus!.id, gain: route.sendGain ?? 1 } : null);
      } else if (b.send) b.send.gain.value = route.sendGain ?? 1;
    }
    return b;
  }

  /** Change a mix bus's fader (linear gain) or processing while playing. */
  setMixBus(spec: MixBusSpec): void {
    const b = this.mixBuses.get(spec.id);
    if (!b || !this.ctx) return;
    b.gain.gain.setTargetAtTime(spec.gain, this.ctx.currentTime, 0.015);
    if (b.fx) applyFx(b.fx, spec.fx, this.ctx);
  }

  /** Change a track's EQ or compressor while playing. */
  setTrackFx(trackId: string, fx: TrackFx): void {
    const b = this.buses.get(trackId);
    if (b?.fx && this.ctx) applyFx(b.fx, fx, this.ctx);
  }

  /** Move a track's pan (-1 left to 1 right) while playing, smoothly. */
  setTrackPan(trackId: string, pan: number): void {
    const b = this.buses.get(trackId);
    if (!b?.panner || !this.ctx) return;
    b.panner.pan.setTargetAtTime(pan, this.ctx.currentTime, 0.015);
  }

  /** Move a track's fader while playing (linear gain), with a short ramp so it does not click. */
  setTrackGain(trackId: string, level: number): void {
    const b = this.buses.get(trackId);
    if (!b || !this.ctx) return;
    b.gain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.015);
  }

  /** Current peak levels: the master and each track that has sounded. */
  meters(): { master: StereoPeak; tracks: Record<string, StereoPeak> } {
    const silent: StereoPeak = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
    if (!this.master) return { master: silent, tracks: {} };
    const tracks: Record<string, StereoPeak> = {};
    for (const [id, b] of this.buses) tracks[id] = readMeter(b, this.scratch);
    for (const [id, b] of this.mixBuses) tracks[id] = readMeter(b, this.scratch);
    return { master: readMeter(this.master, this.scratch), tracks };
  }

  private async feed(run: number, clip: AudioClip, sinkFor: (mediaId: string) => Promise<AudioBufferSink | null>) {
    const ctx = this.ctx!;
    const sink = await sinkFor(clip.mediaId);
    if (!sink || run !== this.run) return;
    // Volume and fades ride on one gain node per clip.
    const clipGain = ctx.createGain();
    const made = clipOut(ctx, clipGain, clip, this.bus(clip.trackId, clip.trackGain, clip.trackFx, clip).input, { ctxAt: (t) => this.ctxStart + (t - this.t0), from: this.t0 });
    this.clipGains.add(clipGain);
    for (const n of made) this.clipGains.add(n);
    automateClipGain(clipGain.gain, clip, (t) => this.ctxStart + (t - this.t0), this.t0);
    const fromSrc = clip.sourceInSecs + Math.max(0, this.t0 - clip.startSecs) * clip.speed;
    const toSrc = clip.sourceInSecs + clip.durationSecs * clip.speed;
    const it = clipBuffers(sink, clip, fromSrc, toSrc);
    const plan = playPlan(clip.speed, !!clip.keepPitch, clip.voice);
    if (plan.stretch !== 1) return this.feedStretched(run, clip, it, fromSrc, toSrc, clipGain, plan);
    try {
      for await (const block of it) {
        if (run !== this.run) break;
        const slot = slotFor(clip, block.timestamp, block.duration, this.t0, this.ctxStart, ctx.currentTime);
        if (slot) {
          const node = ctx.createBufferSource();
          node.buffer = block.buffer;
          node.playbackRate.value = clip.speed;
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

  /** Play a clip time-stretched, so a speed change keeps its pitch (or a voice shifts it). */
  private async feedStretched(run: number, clip: AudioClip, it: AsyncGenerator<Block>, fromSrc: number, toSrc: number, clipGain: GainNode, plan: { rate: number; stretch: number }) {
    const ctx = this.ctx!;
    const startTl = clip.startSecs + (fromSrc - clip.sourceInSecs) / clip.speed;
    const stretched = keepPitch(it, fromSrc, toSrc, plan.stretch);
    try {
      for await (const { buffer, at } of stretched) {
        if (run !== this.run) break;
        const when = this.ctxStart + (startTl + at / plan.rate - this.t0);
        const late = Math.max(0, ctx.currentTime - when);
        if (late < buffer.duration / plan.rate) {
          const node = ctx.createBufferSource();
          node.buffer = buffer;
          node.playbackRate.value = plan.rate;
          node.connect(clipGain);
          node.start(when + late, late * plan.rate);
          node.onended = () => this.nodes.delete(node);
          this.nodes.add(node);
        }
        while (run === this.run && when - ctx.currentTime > LOOKAHEAD_SECS) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
    } finally {
      await stretched.return(undefined).catch(() => {});
      await it.return(undefined).catch(() => {});
    }
  }
}
