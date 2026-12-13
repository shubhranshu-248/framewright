import { flicksToSeconds, type ClipView, type ProjectView, type TitleStyle } from "@framewright/engine-wasm";
import { hasOwnSound } from "../player/sound";
import { create } from "zustand";
import type { AsrWord } from "../ai/asr-protocol";
import { asrModel, type AsrDevice, type AsrModelId } from "../ai/models";
import { captionsToCues, placeWords, planWindows, wordsToCaptions, type CaptionLength, type Placement } from "./captions";
import { exportSource } from "./media-files";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { monoOf } from "./silences";
import { SUBTITLE_STYLE } from "./subtitles";
import { markedRange, useTimelineRange } from "./timeline-range";

/** How the captions come on: plain subtitles, the spoken word lit up, or words popping on as said. */
export type CaptionLook = "subtitle" | "karaoke" | "words";

export interface CaptionOptions {
  model: AsrModelId;
  device: AsrDevice;
  language: string;
  /** Captions in the spoken language, or translated into English. */
  task: "transcribe" | "translate";
  /** The whole timeline's mix (or its In-Out range), or the selected clips' own sound. */
  source: "timeline" | "selection";
  length: CaptionLength;
  look: CaptionLook;
}

export type CaptionStage =
  | { kind: "idle" }
  | { kind: "preparing" }
  | { kind: "loading"; loaded: number; total: number }
  | { kind: "listening"; done: number; total: number; preview: string }
  | { kind: "done"; count: number }
  | { kind: "error"; message: string };

export const useAutoCaptions = create<{ stage: CaptionStage; abort: AbortController | null }>(() => ({ stage: { kind: "idle" }, abort: null }));

const RATE = 16000;

/** Captions look like subtitles, but bigger and higher for the social styles. */
export function captionStyle(look: CaptionLook, length: CaptionLength): TitleStyle {
  if (look === "subtitle") return { ...SUBTITLE_STYLE };
  const social = length === "short";
  return {
    ...SUBTITLE_STYLE,
    size: social ? 76 : 60,
    weight: 800,
    y: social ? 760 : 860,
    outline: social ? 7 : 5,
    animation: look,
  };
}

/** Clips whose sound can be listened to: picked ones with audio, not reversed, freeze, title or muted. */
export function soundClips(view: ProjectView, ids: readonly string[]): { clip: ClipView; fingerprint: string; total: number }[] {
  const media = new Map(view.media.map((m) => [m.id, m]));
  const sound = hasOwnSound(view);
  const out: { clip: ClipView; fingerprint: string; total: number }[] = [];
  for (const t of view.tracks) {
    if (t.muted) continue;
    for (const c of t.clips) {
      const m = media.get(c.media);
      if (!ids.includes(c.id) || !m || !sound(c) || c.reversed) continue;
      out.push({ clip: c, fingerprint: m.fingerprint, total: flicksToSeconds(m.duration) });
    }
  }
  return out.sort((a, b) => a.clip.start - b.clip.start);
}

/** Any sample rate to 16 kHz mono, the rate Whisper hears at. */
async function to16k(channels: readonly Float32Array[], rate: number): Promise<Float32Array> {
  const len = channels[0]?.length ?? 0;
  if (!len) return new Float32Array(0);
  const mono = new Float32Array(len);
  for (const ch of channels) for (let i = 0; i < len; i++) mono[i] = mono[i]! + ch[i]! / channels.length;
  if (rate === RATE) return mono;
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil((len * RATE) / rate)), RATE);
  const buf = ctx.createBuffer(1, len, rate);
  buf.copyToChannel(mono, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0).slice();
}

/** The sound to listen to and where each stretch of it lands on the timeline. */
async function gather(opts: CaptionOptions, view: ProjectView, check: () => void): Promise<{ audio: Float32Array; places: Placement[] } | string> {
  if (opts.source === "selection") {
    const clips = soundClips(view, useSelection.getState().clips);
    if (!clips.length) return "Select the clips with speech first";
    const parts: Float32Array[] = [];
    const places: Placement[] = [];
    let at = 0;
    for (const { clip, fingerprint } of clips) {
      const speed = (clip.speed ?? 1000) / 1000;
      const from = flicksToSeconds(clip.sourceIn);
      const to = from + flicksToSeconds(clip.duration) * speed;
      const { mono, rate } = await monoOf(fingerprint, from, to);
      check();
      const a = await to16k([mono], rate);
      parts.push(a);
      places.push({ from: at / RATE, to: (at + a.length) / RATE, at: flicksToSeconds(clip.start), speed });
      at += a.length;
    }
    const audio = new Float32Array(at);
    let o = 0;
    for (const p of parts) {
      audio.set(p, o);
      o += p.length;
    }
    return { audio, places };
  }
  const { renderMix } = await import("../export/render");
  const ctrl = new AbortController();
  const mix = await renderMix(view, exportSource, ctrl.signal);
  check();
  if (!mix) return "There is no sound on the timeline to caption";
  const range = markedRange(useTimelineRange.getState()) ?? [0, mix.duration];
  const a = Math.floor(range[0] * mix.sampleRate);
  const b = Math.min(mix.length, Math.ceil(range[1] * mix.sampleRate));
  if (b - a < mix.sampleRate * 0.5) return "The marked range is too short to caption";
  const chans = Array.from({ length: mix.numberOfChannels }, (_, i) => mix.getChannelData(i).subarray(a, b));
  const audio = await to16k(chans, mix.sampleRate);
  return { audio, places: [{ from: 0, to: audio.length / RATE, at: a / mix.sampleRate, speed: 1 }] };
}

/**
 * Listen to the speech and put it on a new Captions track, one title per
 * caption, in one undo step. Every caption is an ordinary title: retype,
 * restyle, move or delete it like any other (section 5.5: AI results stay editable).
 */
export async function makeCaptions(opts: CaptionOptions): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useAutoCaptions.getState().abort) return 0;
  const abort = new AbortController();
  const set = (stage: CaptionStage) => useAutoCaptions.setState({ stage });
  useAutoCaptions.setState({ abort, stage: { kind: "preparing" } });
  const check = () => {
    if (abort.signal.aborted) throw new DOMException("cancelled", "AbortError");
  };
  try {
    const got = await gather(opts, session.view(), check);
    if (typeof got === "string") {
      set({ kind: "error", message: got });
      return 0;
    }
    const windows = planWindows(got.audio, RATE);
    if (!windows.length) {
      set({ kind: "error", message: "No speech found: the sound is silent" });
      return 0;
    }
    const { transcribe } = await import("../ai/asr");
    let preview = "";
    const words: AsrWord[] = await transcribe(
      { model: opts.model, device: opts.device, audio: got.audio, windows, language: opts.language, task: asrModel(opts.model).translates ? opts.task : "transcribe" },
      (p) => {
        if (p.stage === "loading") set({ kind: "loading", loaded: p.loaded, total: p.total });
        else {
          if (p.words.length) preview = p.words.slice(-12).map((w) => w.text).join(" ");
          set({ kind: "listening", done: p.done, total: p.total, preview });
        }
      },
      abort.signal,
    );
    const caps = wordsToCaptions(placeWords(words, got.places), opts.length);
    if (!caps.length) {
      set({ kind: "error", message: "No speech found in the sound" });
      return 0;
    }
    session.importCaptions(opts.task === "translate" ? "Captions (English)" : "Captions", captionsToCues(caps), captionStyle(opts.look, opts.length));
    set({ kind: "done", count: caps.length });
    void import("./transcript").then((m) => m.useEditLeftTab.setState({ tab: "transcript" }));
    useProject.setState({ notice: `Added ${caps.length} caption${caps.length === 1 ? "" : "s"}` });
    return caps.length;
  } catch (e) {
    if (abort.signal.aborted) set({ kind: "idle" });
    else set({ kind: "error", message: friendly(e) });
    return 0;
  } finally {
    useAutoCaptions.setState({ abort: null });
  }
}

/** Say what went wrong in words a person can act on. */
export function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/failed to fetch|networkerror|load failed|err_|http 4|http 5|status: 4|status: 5/i.test(m)) return "Could not download the speech model. Check the internet connection and try again.";
  if (/out of memory|oom|allocation/i.test(m)) return "Not enough memory for this model. Try Fast, or close other tabs.";
  if (/quota/i.test(m)) return "Not enough storage space for the model. Free some space in Storage below.";
  return `Could not make captions: ${m}`;
}

export function cancelCaptions(): void {
  useAutoCaptions.getState().abort?.abort();
}
