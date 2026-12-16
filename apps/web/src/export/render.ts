import { cutoutExact } from "../player/mattes";
import { playPlan } from "../player/voice";
import { facesExact } from "../player/faces";
import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioSample,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  WavOutputFormat,
  Mp3OutputFormat,
  WebMOutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  StreamTarget,
  canEncodeAudio,
  canEncodeVideo,
  type Quality,
  type StreamTargetChunk,
  type WrappedCanvas,
} from "mediabunny";
import type { ProjectView } from "@framewright/engine-wasm";
import { createCompositor, type Compositor, type Layer } from "../player/compositor";
import { audioClipsFrom, automateClipGain, clipBuffers, clipOut, slotFor, trackBuses } from "../player/audio";
import { loadClean } from "../player/clean";
import { keepPitch } from "../player/stretch";
import { frameSecs, timelineEnd, videoLayersAt, type LayerHit } from "../player/resolve";
import { copyCanvas, reverseFrames } from "../player/reverse";
import { drawnImage, isDrawn } from "../player/title";
import { loadPicture } from "../player/pictures";
import { inBetween } from "../ai/interpolate";
import { MB, audioBitrate, fitBitrate } from "./fit-size";
import { needsUpscale } from "../ai/upscale-tiles";
import { upscaleInto } from "../ai/upscale";
import { prepareSpectra } from "../player/spectrum";
import { planLoudness } from "./loudness";
import { formatInfo, type ExportFormat } from "./formats";
import { GifWriter, gifPlan } from "./gif";
import { WebpAnimWriter, webpPlan } from "./webp";
import { encodeFlac } from "./flac";
import { makeCanvas } from "../player/canvas";
import { ZipWriter, frameName } from "./zip";
import { yieldToPage } from "./yield";

/**
 * Export (P4-01): every frame of the timeline is decoded from the original
 * files at project resolution, blended by the same compositor as the viewer,
 * and encoded with the hardware encoder through WebCodecs. The sound of all
 * clips is mixed offline (OfflineAudioContext) and encoded as AAC. Nothing
 * leaves the device (R4).
 */
export type ExportQuality = "medium" | "high" | "very-high";

export interface ExportOptions {
  quality: ExportQuality;
  /** Fit the file into this many bytes (constant bitrate); `quality` is used when absent. */
  targetBytes?: number;
  /** Container and codecs; MP4 with H.264 when left out. */
  format?: ExportFormat;
  /** Frame size to write; the project's when left out. Both sides even. */
  size?: { width: number; height: number };
  /** Only this part of the timeline, in seconds; the whole timeline when left out. */
  range?: { from: number; to: number };
  /** Write here (a file the user picked) instead of building a Blob. */
  writable?: WritableStream<StreamTargetChunk>;
  /** Bring the mix to this integrated loudness (LUFS); left as mixed when absent. */
  loudness?: number;
  /** Name for files inside the output (PNG sequence frames); the project's name when left out. */
  fileName?: string;
  /**
   * The sound already mixed (on the page, where the audio engine lives) for an
   * export running in a worker; null when the range has no sound. Mixed here
   * when left out.
   */
  premixed?: Premixed | null;
  /** 0..1 */
  onProgress?: (fraction: number, note: string) => void;
  signal?: AbortSignal;
}

export interface ExportResult {
  blob: Blob | null;
  frames: number;
  seconds: number;
  /** Clips that had to use their proxy because the original was not open. */
  usedProxies: number;
  codec: string;
  /** Frame size written. */
  width: number;
  height: number;
  audioCodec: string | null;
  /** The timeline has sound but this device has no audio encoder. */
  silent: boolean;
  /** What loudness normalisation did, when it was asked for and there was sound. */
  loudness: { measured: number; result: number; limitedByPeak: boolean } | null;
}

/** A finished mix, planar, ready to encode. */
export interface Premixed {
  channels: Float32Array[];
  sampleRate: number;
  loudness: ExportResult["loudness"];
}

export type ExportSource = (fingerprint: string) => Promise<{ blob: Blob; proxy: boolean } | null>;

export class ExportCancelledError extends Error {
  override name = "ExportCancelledError";
}

const QUALITY = { medium: QUALITY_MEDIUM, high: QUALITY_HIGH, "very-high": QUALITY_VERY_HIGH } as const;

interface Opened {
  input: Input;
  video: { width: number; height: number; track: Awaited<ReturnType<Input["getPrimaryVideoTrack"]>> } | null;
  audio: AudioBufferSink | null;
  proxy: boolean;
}

/** Decoded frames of one clip, walked forward in step with export time. */
interface Walker {
  it: AsyncGenerator<WrappedCanvas, void, unknown>;
  current: WrappedCanvas | null;
  next: WrappedCanvas | null;
  done: boolean;
  /** Scratch canvas for frame blending, made on first use. */
  mix?: HTMLCanvasElement | OffscreenCanvas;
  /** The AI in-between frame, reused. */
  ai?: HTMLCanvasElement | OffscreenCanvas;
  /** Decoded at the file's own size, to go through the upscaler. */
  upscale?: boolean;
  /** The upscaled frame, reused. */
  big?: HTMLCanvasElement | OffscreenCanvas;
}

/**
 * How much of the next frame to mix in at source time `t`, between a frame
 * shown at `a` and the next at `b` (0 = all of the first). Only for clips
 * slower than their media: at normal speed or faster every output frame
 * already has a source frame of its own.
 */
export function blendWeight(a: number, b: number, t: number, speed: number): number {
  if (speed <= 0 || speed >= 1 || !(b > a)) return 0;
  return Math.min(1, Math.max(0, (t - a) / (b - a)));
}

/** The frames to export: first frame index and count, from an optional range. */
export function frameSpan(end: number, fps: number, range?: { from: number; to: number }): { first: number; count: number } {
  const from = Math.max(0, Math.min(range?.from ?? 0, end));
  const to = Math.max(from, Math.min(range?.to ?? end, end));
  const first = Math.floor(from * fps + 1e-6);
  const last = Math.ceil(to * fps - 1e-6);
  return { first, count: Math.max(0, last - first) };
}

/** Open each media file once, on first use. */
function opener(view: ProjectView, source: ExportSource): { open: (mediaId: string) => Promise<Opened | null>; opened: Map<string, Promise<Opened | null>> } {
  const opened = new Map<string, Promise<Opened | null>>();
  const fpOf = new Map(view.media.map((m) => [m.id, m.fingerprint]));
  const open = (mediaId: string) => {
    let p = opened.get(mediaId);
    if (!p) {
      p = (async () => {
        const fp = fpOf.get(mediaId);
        const src = fp ? await source(fp) : null;
        if (!src) return null;
        const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
        const v = await input.getPrimaryVideoTrack();
        const a = await input.getPrimaryAudioTrack();
        return {
          input,
          video: v && (await v.canDecode()) ? { width: v.displayWidth, height: v.displayHeight, track: v } : null,
          audio: a && (await a.canDecode()) ? new AudioBufferSink(a) : null,
          proxy: src.proxy,
        };
      })();
      opened.set(mediaId, p);
    }
    return p;
  };
  return { open, opened };
}

/**
 * One frame of the timeline at full project size, as a PNG: what the export
 * would write at time `t`.
 */
export async function exportStill(view: ProjectView, source: ExportSource, t: number): Promise<Blob> {
  await prepareSpectra(view);
  const { width, height } = view;
  const { open, opened } = opener(view, source);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const compositor: Compositor = await createCompositor(canvas);
  try {
    const layers: Layer[] = [];
    for (const hit of videoLayersAt(view, t)) {
      const base = { opacity: hit.opacity, blend: hit.blend, grade: hit.grade, transform: hit.transform, motion: hit.motion, lut: hit.lut, key: hit.key, lumaKey: hit.lumaKey, adjust: hit.adjust, time: hit.sourceSecs, effects: hit.effects, mask: hit.mask, frame: hit.frame, blurFill: hit.blurFill, flip: hit.flip, curves: hit.curves, qualifier: hit.qualifier, highlight: hit.highlight };
      if (isDrawn(hit)) {
        const image = await drawnFor(hit, width, height);
        if (image) layers.push({ image, ...base });
        continue;
      }
      const o = await open(hit.mediaId);
      if (!o?.video?.track) continue;
      const sink = new CanvasSink(o.video.track, { width, height, fit: "contain", alpha: true });
      const frame = await sink.getCanvas(frameSecs(hit));
      if (frame) layers.push({ image: await cutoutExact(await facesExact(frame.canvas, hit.faces, frame.timestamp, `exportf:${hit.clipId}`), hit.cutout, frame.timestamp, `export:${hit.clipId}`), ...base });
    }
    compositor.render(layers);
    // A WebGPU canvas is only readable in the task that drew it: copy it now.
    const copy = document.createElement("canvas");
    copy.width = width;
    copy.height = height;
    copy.getContext("2d")!.drawImage(canvas, 0, 0);
    return await new Promise<Blob>((resolve, reject) => copy.toBlob((b) => (b ? resolve(b) : reject(new Error("could not encode the PNG"))), "image/png"));
  } finally {
    compositor.dispose();
    for (const p of opened.values()) void p.then((o) => o?.input.dispose());
  }
}

export async function exportTimeline(view: ProjectView, source: ExportSource, opts: ExportOptions): Promise<ExportResult> {
  await prepareSpectra(view);
  const fps = view.fpsNum / view.fpsDen;
  const end = timelineEnd(view);
  if (!(end > 0)) throw new Error("the timeline is empty");
  const { first, count: frames } = frameSpan(end, fps, opts.range);
  if (frames === 0) throw new Error("the range is empty");
  const from = first / fps;
  const to = Math.min(end, (first + frames) / fps);
  const fmt = formatInfo(opts.format ?? "mp4-h264");
  if (fmt.container === "gif" || fmt.container === "webp" || fmt.container === "zip") return exportAnimated(fmt.container === "zip" ? "png" : fmt.container, view, source, opts, first, frames, fps);
  if (fmt.container === "flac") return exportFlac(view, source, opts, from, to, frames);
  const { width, height } = opts.size ?? view;
  let codec: string | null = null;
  if (fmt.video === "avc") {
    // The default keeps working on builds without H.264 by falling back to VP9.
    codec = (await canEncodeVideo("avc", { width, height })) ? "avc" : (await canEncodeVideo("vp9", { width, height })) ? "vp9" : null;
    if (!codec) throw new Error("this device cannot encode H.264 or VP9 at this size");
  } else if (fmt.video === "hevc" || fmt.video === "av1" || fmt.video === "vp9") {
    codec = (await canEncodeVideo(fmt.video, { width, height })) ? fmt.video : null;
    if (!codec) throw new Error(`this device has no ${fmt.label} encoder for ${width}×${height}`);
  }
  const check = () => {
    if (opts.signal?.aborted) throw new ExportCancelledError("export cancelled");
  };

  const { open, opened } = opener(view, source);

  const canvas = makeCanvas(width, height);
  const compositor: Compositor | null = codec ? await createCompositor(canvas) : null;
  const buffer = opts.writable ? null : new BufferTarget();
  const output = new Output({
    format:
      fmt.container === "wav"
        ? new WavOutputFormat()
        : fmt.container === "mp3"
          ? new Mp3OutputFormat()
        : fmt.container === "webm"
          ? new WebMOutputFormat()
          : new Mp4OutputFormat({ fastStart: opts.writable ? false : "in-memory" }),
    target: buffer ?? new StreamTarget(opts.writable!, { chunked: true }),
  });
  const clips = audioClipsFrom(view, from).filter((c) => c.startSecs < to);
  let videoBitrate: number | Quality = QUALITY[opts.quality];
  if (codec && opts.targetBytes) {
    const fit = fitBitrate(opts.targetBytes, to - from, clips.length > 0 ? audioBitrate("aac") : 0);
    if (fit === null) throw new Error(`${Math.round(opts.targetBytes / MB)} MB is too small for ${Math.round(to - from)} s of video; export a shorter range or pick a bigger size`);
    videoBitrate = fit;
  }
  const video = codec
    ? new CanvasSource(canvas, { codec: codec as "avc", bitrate: videoBitrate, keyFrameInterval: 2, ...(typeof videoBitrate === "number" ? { bitrateMode: "constant" as const } : {}) })
    : null;
  if (video) output.addVideoTrack(video, { frameRate: fps });
  if (!codec && clips.length === 0) throw new Error("there is no sound in this range");
  // AAC plays everywhere; Chromium builds without it get Opus, which MP4 also carries.
  let audioCodec: "aac" | "opus" | "pcm-s24" | "mp3" | null = null;
  if (fmt.audio.includes("mp3") && clips.length > 0) await ensureMp3Encoder();
  if (clips.length > 0) {
    for (const c of fmt.audio) {
      if (c === "flac") continue;
      if (c === "pcm-s24" || (await canEncodeAudio(c, { numberOfChannels: 2, sampleRate: view.sampleRate, bitrate: c === "opus" ? 160_000 : 192_000 }))) {
        audioCodec = c;
        break;
      }
    }
  }
  const audio = audioCodec
    ? new AudioSampleSource(audioCodec === "pcm-s24" ? { codec: audioCodec } : { codec: audioCodec, bitrate: audioCodec === "opus" ? 160_000 : 192_000 })
    : null;
  if (audio) output.addAudioTrack(audio);

  const walkers = new Map<string, Walker>();
  let loudness: ExportResult["loudness"] = null;
  try {
    await output.start();

    // Sound first: it is quick, and a failure there should not waste a long video encode.
    if (audio) {
      let mix = opts.premixed;
      if (mix === undefined) {
        opts.onProgress?.(0, "Mixing sound");
        mix = await soundFor(view, clips, from, to, open, check, opts.loudness);
      }
      if (mix) {
        loudness = mix.loudness;
        await addPlanar(audio, mix.channels, mix.sampleRate, check);
      }
      audio.close();
    }

    for (let i = 0; video && compositor && i < frames; i++) {
      check();
      const t = (first + i) / fps;
      const hits = videoLayersAt(view, t);
      const live = new Set(hits.map((h) => h.clipId));
      for (const [id, w] of walkers) {
        if (!live.has(id)) {
          void w.it.return();
          walkers.delete(id);
        }
      }
      const layers: Layer[] = [];
      for (const hit of hits) {
        if (isDrawn(hit)) {
          const image = await drawnFor(hit, width, height);
          if (image) layers.push({ image, opacity: hit.opacity, blend: hit.blend, grade: hit.grade, transform: hit.transform, motion: hit.motion, lut: hit.lut, key: hit.key, lumaKey: hit.lumaKey, adjust: hit.adjust, time: hit.sourceSecs, effects: hit.effects, mask: hit.mask, frame: hit.frame, blurFill: hit.blurFill, flip: hit.flip, curves: hit.curves, qualifier: hit.qualifier, highlight: hit.highlight });
          continue;
        }
        const frame = await frameFor(hit, walkers, open, width, height);
        if (frame) layers.push({ image: await cutoutExact(await facesExact(frame.canvas, hit.faces, frame.timestamp, `exportf:${hit.clipId}`), hit.cutout, frame.timestamp, `export:${hit.clipId}`), opacity: hit.opacity, blend: hit.blend, grade: hit.grade, transform: hit.transform, motion: hit.motion, lut: hit.lut, key: hit.key, lumaKey: hit.lumaKey, adjust: hit.adjust, time: hit.sourceSecs, effects: hit.effects, mask: hit.mask, frame: hit.frame, blurFill: hit.blurFill, flip: hit.flip, curves: hit.curves, qualifier: hit.qualifier, highlight: hit.highlight });
      }
      compositor.render(layers);
      await video.add(i / fps, 1 / fps);
      if (i % 5 === 0) opts.onProgress?.(i / frames, `Frame ${i + 1} of ${frames}`);
    }
    video?.close();
    opts.onProgress?.(1, "Finishing the file");
    await output.finalize();
    let usedProxies = 0;
    for (const p of opened.values()) if ((await p)?.proxy) usedProxies++;
    return {
      blob: buffer?.buffer ? new Blob([buffer.buffer], { type: fmt.mime }) : null,
      frames,
      seconds: to - from,
      usedProxies,
      codec: codec ?? "none",
      width,
      height,
      audioCodec,
      silent: clips.length > 0 && !audioCodec,
      loudness,
    };
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    for (const w of walkers.values()) void w.it.return();
    compositor?.dispose();
    for (const p of opened.values()) void p.then((o) => o?.input.dispose());
  }
}

let mp3Registered = false;

/** Browsers have no MP3 encoder; load LAME (LGPL, see ADR-010) only when an MP3 is asked for. */
async function ensureMp3Encoder(): Promise<void> {
  if (mp3Registered || (await canEncodeAudio("mp3").catch(() => false))) return;
  const { registerMp3Encoder } = await import("@mediabunny/mp3-encoder");
  registerMp3Encoder();
  mp3Registered = true;
}

/** The mix of the range as a lossless FLAC file, encoded by the app. */
async function exportFlac(view: ProjectView, source: ExportSource, opts: ExportOptions, from: number, to: number, frames: number): Promise<ExportResult> {
  const check = () => {
    if (opts.signal?.aborted) throw new ExportCancelledError("export cancelled");
  };
  const clips = audioClipsFrom(view, from).filter((c) => c.startSecs < to);
  if (clips.length === 0) throw new Error("there is no sound in this range");
  const { open, opened } = opener(view, source);
  try {
    opts.onProgress?.(0, "Mixing sound");
    const part = await mixAudio(view, clips, from, to, open, check);
    const loudness = opts.loudness !== undefined ? normalise(part, opts.loudness) : null;
    check();
    opts.onProgress?.(0.5, "Encoding FLAC");
    const channels = Array.from({ length: part.numberOfChannels }, (_, c) => part.getChannelData(c));
    const blob = encodeFlac(channels, part.sampleRate, 24);
    if (opts.writable) {
      const w = (opts.writable as WritableStream<unknown>).getWriter();
      await w.write({ type: "write", data: new Uint8Array(await blob.arrayBuffer()), position: 0 } as unknown);
      await w.close();
    }
    let usedProxies = 0;
    for (const p of opened.values()) if ((await p)?.proxy) usedProxies++;
    opts.onProgress?.(1, "Done");
    return { blob: opts.writable ? null : blob, frames, seconds: to - from, usedProxies, codec: "none", width: 0, height: 0, audioCodec: "flac", silent: false, loudness };
  } finally {
    for (const p of opened.values()) void p.then((o) => o?.input.dispose());
  }
}

/**
 * An animated GIF or WebP of the range, silent and looping. GIF: up to 15
 * fps and 960 pixels on the longer side, each frame with its own palette.
 * WebP: up to 24 fps and 1280 pixels, each frame encoded by the browser.
 * PNG: every frame at full size and rate, see-through where nothing covers
 * the picture, in a ZIP.
 */
async function exportAnimated(kind: "gif" | "webp" | "png", view: ProjectView, source: ExportSource, opts: ExportOptions, first: number, frames: number, fps: number): Promise<ExportResult> {
  const base = opts.size ?? view;
  const plan = kind === "png" ? { fps, width: base.width, height: base.height } : (kind === "gif" ? gifPlan : webpPlan)(fps, base.width, base.height);
  const { width, height } = plan;
  const from = first / fps;
  const seconds = frames / fps;
  const count = Math.max(1, Math.round(seconds * plan.fps));
  const check = () => {
    if (opts.signal?.aborted) throw new ExportCancelledError("export cancelled");
  };
  const { open, opened } = opener(view, source);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const compositor = await createCompositor(canvas, { transparent: kind === "png" });
  const copy = document.createElement("canvas");
  copy.width = width;
  copy.height = height;
  const ctx = copy.getContext("2d", { willReadFrequently: true })!;
  const gif = kind === "gif" ? new GifWriter(width, height) : null;
  const webp = kind === "webp" ? new WebpAnimWriter(width, height) : null;
  const zip = kind === "png" ? new ZipWriter() : null;
  const frameBase = opts.fileName ?? view.name;
  const walkers = new Map<string, Walker>();
  try {
    // Frame times are rounded on the running total so the length stays exact.
    let shown = 0;
    for (let i = 0; i < count; i++) {
      check();
      const t = from + i / plan.fps;
      const hits = videoLayersAt(view, t);
      const live = new Set(hits.map((h) => h.clipId));
      for (const [id, w] of walkers) {
        if (!live.has(id)) {
          void w.it.return();
          walkers.delete(id);
        }
      }
      const layers: Layer[] = [];
      for (const hit of hits) {
        const look = { opacity: hit.opacity, blend: hit.blend, grade: hit.grade, transform: hit.transform, motion: hit.motion, lut: hit.lut, key: hit.key, lumaKey: hit.lumaKey, adjust: hit.adjust, time: hit.sourceSecs, effects: hit.effects, mask: hit.mask, frame: hit.frame, blurFill: hit.blurFill, flip: hit.flip, curves: hit.curves, qualifier: hit.qualifier };
        if (isDrawn(hit)) {
          const image = await drawnFor(hit, width, height);
          if (image) layers.push({ image, ...look });
          continue;
        }
        const frame = await frameFor(hit, walkers, open, width, height);
        if (frame) layers.push({ image: await cutoutExact(await facesExact(frame.canvas, hit.faces, frame.timestamp, `exportf:${hit.clipId}`), hit.cutout, frame.timestamp, `export:${hit.clipId}`), ...look });
      }
      compositor.render(layers);
      // A WebGPU canvas is only readable in the task that drew it: copy it now.
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(canvas, 0, 0);
      if (zip) {
        const png = await new Promise<Blob>((resolve, reject) => copy.toBlob((b) => (b ? resolve(b) : reject(new Error("could not encode the PNG"))), "image/png"));
        zip.add(frameName(frameBase, i, count), new Uint8Array(await png.arrayBuffer()));
      } else if (gif) {
        // Hundredths of a second.
        const until = Math.round(((i + 1) / plan.fps) * 100);
        gif.add(ctx.getImageData(0, 0, width, height).data, until - shown);
        shown = until;
      } else {
        const until = Math.round(((i + 1) / plan.fps) * 1000);
        const still = await new Promise<Blob>((resolve, reject) => copy.toBlob((b) => (b && b.type === "image/webp" ? resolve(b) : reject(new Error("this browser cannot encode WebP"))), "image/webp", 0.85));
        webp!.add(new Uint8Array(await still.arrayBuffer()), until - shown);
        shown = until;
      }
      if (i % 3 === 0) opts.onProgress?.(i / count, `Frame ${i + 1} of ${count}`);
      // Let the page breathe: quantising is done on the main thread.
      if (i % 10 === 9) await yieldToPage();
    }
    opts.onProgress?.(1, "Finishing the file");
    const blob = zip ? zip.finish() : gif ? gif.finish() : webp!.finish();
    if (opts.writable) {
      const w = (opts.writable as WritableStream<unknown>).getWriter();
      await w.write({ type: "write", data: new Uint8Array(await blob.arrayBuffer()), position: 0 } as unknown);
      await w.close();
    }
    let usedProxies = 0;
    for (const p of opened.values()) if ((await p)?.proxy) usedProxies++;
    return { blob: opts.writable ? null : blob, frames: count, seconds, usedProxies, codec: kind, width, height, audioCodec: null, silent: false, loudness: null };
  } finally {
    for (const w of walkers.values()) void w.it.return();
    compositor.dispose();
    for (const p of opened.values()) void p.then((o) => o?.input.dispose());
  }
}

/** The clip's frame for this export time: the newest decoded frame not after it. */
async function frameFor(
  hit: LayerHit,
  walkers: Map<string, Walker>,
  open: (mediaId: string) => Promise<Opened | null>,
  width: number,
  height: number,
): Promise<WrappedCanvas | null> {
  let w = walkers.get(hit.clipId);
  if (!w) {
    const o = await open(hit.mediaId);
    if (!o?.video?.track) return null;
    // Scale to the project frame, keeping the picture's shape; a clip set to
    // upscale (and smaller than the frame) decodes at its own size instead.
    const upscale = !!hit.upscale && needsUpscale(o.video.width, o.video.height, width, height);
    const sink = upscale ? new CanvasSink(o.video.track, { poolSize: 3 }) : new CanvasSink(o.video.track, { width, height, fit: "contain", alpha: true, poolSize: 3 });
    const it = hit.reversed
      ? (reverseFrames((a, b) => sink.canvases(a, b), hit.mediaSecs ?? 0, hit.sourceSecs, hit.mediaSecs ?? 0, copyCanvas) as AsyncGenerator<WrappedCanvas, void, unknown>)
      : sink.canvases(hit.sourceSecs);
    w = { it, current: null, next: null, done: false, ...(upscale ? { upscale } : {}) };
    walkers.set(hit.clipId, w);
  }
  const frame = await walkTo(hit, w);
  if (!frame || !w.upscale) return frame;
  const { width: fw, height: fh } = frame.canvas;
  w.big = await upscaleInto(frame.canvas, fw, fh, width, height, w.big);
  return { ...frame, canvas: w.big as HTMLCanvasElement };
}

/** Step the clip's decoded frames to the hit's source time (mixing two for frame blending). */
async function walkTo(hit: LayerHit, w: Walker): Promise<WrappedCanvas | null> {
  const eps = 1e-4;
  for (;;) {
    if (!w.next && !w.done) {
      const r = await w.it.next();
      if (r.done) w.done = true;
      else w.next = r.value;
    }
    if (w.next && (w.next.timestamp <= hit.sourceSecs + eps || !w.current)) {
      w.current = w.next;
      w.next = null;
      continue;
    }
    if ((hit.frameBlend || hit.interpolate) && !hit.reversed && w.current && w.next) {
      const f = blendWeight(w.current.timestamp, w.next.timestamp, hit.sourceSecs, hit.speed);
      if (f > 0.01 && hit.interpolate) {
        const { width, height } = w.current.canvas;
        const key = `${hit.clipId}|${w.current.timestamp}|${w.next.timestamp}`;
        const mid = await inBetween(key, w.current.canvas, w.next.canvas, width, height, f, w.ai);
        if (mid) {
          w.ai = mid;
          return { ...w.current, canvas: mid as HTMLCanvasElement };
        }
      }
      if (f > 0.01) return mixFrames(w, w.current, w.next, f);
    }
    return w.current;
  }
}

const bigPictures = new Map<string, Promise<HTMLCanvasElement | OffscreenCanvas>>();

/**
 * A drawn layer's picture: titles and colours as the viewer draws them, and
 * stills set to upscale (smaller than the frame) through the upscaler, once
 * per file and frame size.
 */
async function drawnFor(hit: LayerHit, width: number, height: number): Promise<HTMLCanvasElement | null> {
  if (!hit.picture) return drawnImage(hit, width, height);
  const bmp = await loadPicture(hit.picture);
  if (!hit.upscale || !bmp || !needsUpscale(bmp.width, bmp.height, width, height)) return drawnImage(hit, width, height);
  const key = `${hit.picture}|${width}x${height}`;
  let p = bigPictures.get(key);
  if (!p) {
    p = upscaleInto(bmp, bmp.width, bmp.height, width, height);
    p.catch(() => bigPictures.delete(key));
    bigPictures.set(key, p);
    if (bigPictures.size > 8) bigPictures.delete(bigPictures.keys().next().value!);
  }
  return (await p) as HTMLCanvasElement;
}

/** `a` with `f` (0..1) of `b` over it, in the walker's scratch canvas. */
function mixFrames(w: Walker, a: WrappedCanvas, b: WrappedCanvas, f: number): WrappedCanvas {
  const { width, height } = a.canvas;
  if (!w.mix || w.mix.width !== width || w.mix.height !== height) {
    w.mix = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : makeCanvas(width, height);
  }
  const ctx = w.mix.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return a;
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(a.canvas, 0, 0);
  ctx.globalAlpha = f;
  ctx.drawImage(b.canvas, 0, 0);
  ctx.globalAlpha = 1;
  return { ...a, canvas: w.mix };
}

/** Scale a buffer in place to the target loudness, keeping peaks under -1 dBFS. */
/** Mix the sound of `from`..`to` and bring it to the loudness target, if any. */
async function soundFor(
  view: ProjectView,
  clips: ReturnType<typeof audioClipsFrom>,
  from: number,
  to: number,
  open: (mediaId: string) => Promise<Opened | null>,
  check: () => void,
  target: number | undefined,
): Promise<Premixed> {
  const part = await mixAudio(view, clips, from, to, open, check);
  const loudness = target !== undefined ? normalise(part, target) : null;
  return { channels: Array.from({ length: part.numberOfChannels }, (_, c) => part.getChannelData(c)), sampleRate: part.sampleRate, loudness };
}

/**
 * Mix the sound for an export that will run in a worker (the audio engine
 * only exists on the page). Null when the format carries no sound or the
 * range is silent.
 */
export async function premixSound(view: ProjectView, source: ExportSource, opts: Pick<ExportOptions, "format" | "range" | "loudness" | "signal">): Promise<Premixed | null> {
  const fmt = formatInfo(opts.format ?? "mp4-h264");
  if (fmt.audio.length === 0) return null;
  const fps = view.fpsNum / view.fpsDen;
  const end = timelineEnd(view);
  const { first, count } = frameSpan(end, fps, opts.range);
  if (count === 0) return null;
  const from = first / fps;
  const to = Math.min(end, (first + count) / fps);
  const clips = audioClipsFrom(view, from).filter((c) => c.startSecs < to);
  if (clips.length === 0) return null;
  const { open, opened } = opener(view, source);
  const check = () => {
    if (opts.signal?.aborted) throw new ExportCancelledError("export cancelled");
  };
  try {
    return await soundFor(view, clips, from, to, open, check, opts.loudness);
  } finally {
    for (const p of opened.values()) void p.then((o) => o?.input.dispose());
  }
}

/** Encode planar sound a second at a time. */
export async function addPlanar(audio: { add(s: AudioSample): Promise<void> }, channels: readonly Float32Array[], rate: number, check: () => void = () => {}): Promise<void> {
  const n = channels[0]?.length ?? 0;
  for (let at = 0; at < n; at += rate) {
    check();
    const len = Math.min(rate, n - at);
    const data = new Float32Array(len * channels.length);
    channels.forEach((ch, c) => data.set(ch.subarray(at, at + len), c * len));
    const sample = new AudioSample({ data, format: "f32-planar", numberOfChannels: channels.length, sampleRate: rate, timestamp: at / rate });
    try {
      await audio.add(sample);
    } finally {
      sample.close();
    }
  }
}

function normalise(buf: AudioBuffer, target: number): NonNullable<ExportResult["loudness"]> {
  const channels = Array.from({ length: buf.numberOfChannels }, (_, ch) => buf.getChannelData(ch));
  const plan = planLoudness(channels, buf.sampleRate, target);
  if (plan.gain !== 1) {
    for (const data of channels) for (let i = 0; i < data.length; i++) data[i]! *= plan.gain;
  }
  return { measured: plan.measured, result: plan.result, limitedByPeak: plan.limitedByPeak };
}

/** The whole timeline's sound mixed as the export would (for measuring loudness). */
export async function renderMix(view: ProjectView, source: ExportSource, signal?: AbortSignal): Promise<AudioBuffer | null> {
  const clips = audioClipsFrom(view, 0);
  if (clips.length === 0) return null;
  const end = Math.max(...clips.map((c) => c.startSecs + c.durationSecs));
  const { open, opened } = opener(view, source);
  try {
    return await mixAudio(view, clips, 0, end, open, () => {
      if (signal?.aborted) throw new ExportCancelledError("cancelled");
    });
  } finally {
    for (const p of opened.values()) void p.then((o) => o?.input.dispose());
  }
}

/** Mix every clip's sound into one stereo buffer at the project rate. */
async function mixAudio(
  view: ProjectView,
  clips: ReturnType<typeof audioClipsFrom>,
  from: number,
  end: number,
  open: (mediaId: string) => Promise<Opened | null>,
  check: () => void,
): Promise<AudioBuffer> {
  const rate = view.sampleRate;
  // Only the exported range is rendered, plus a second before it so
  // compressors, gates and reverbs are settled when the range starts, as
  // they would be in a whole-timeline render. Timeline t is context t - base.
  const lead = Math.min(from, PREROLL_SECS);
  const base = from - lead;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil((end - base) * rate)), rate);
  const ctxAt = (t: number) => t - base;
  const fxs = clips.flatMap((c) => [c.trackFx, c.clipFx, c.outBus?.fx, c.sendBus?.fx]);
  if (fxs.some((f) => f?.clean || f?.deEss)) await loadClean(ctx);
  const buses = trackBuses(ctx, ctx.destination, clips);
  for (const clip of clips) {
    const o = await open(clip.mediaId);
    if (!o?.audio) continue;
    const gain = ctx.createGain();
    clipOut(ctx, gain, clip, buses.get(clip.trackId) ?? ctx.destination, { ctxAt, from: base });
    automateClipGain(gain.gain, clip, ctxAt, base);
    const srcEnd = clip.sourceInSecs + clip.durationSecs * clip.speed;
    // A clip already playing when the range starts is decoded from there.
    const begin = Math.max(clip.startSecs, base);
    const srcFrom = clip.sourceInSecs + (begin - clip.startSecs) * clip.speed;
    const plan = playPlan(clip.speed, !!clip.keepPitch, clip.voice);
    if (plan.stretch !== 1) {
      for await (const { buffer, at } of keepPitch(clipBuffers(o.audio, clip, srcFrom, srcEnd), srcFrom, srcEnd, plan.stretch)) {
        check();
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.playbackRate.value = plan.rate;
        node.connect(gain);
        node.start(ctxAt(begin + at / plan.rate));
      }
      continue;
    }
    for await (const block of clipBuffers(o.audio, clip, srcFrom, srcEnd)) {
      check();
      const slot = slotFor(clip, block.timestamp, block.duration, base, 0, 0);
      if (!slot) continue;
      const node = ctx.createBufferSource();
      node.buffer = block.buffer;
      node.playbackRate.value = clip.speed;
      node.connect(gain);
      node.start(slot.when, slot.offset, slot.duration);
    }
  }
  const mixed = await ctx.startRendering();
  return lead > 0 ? dropLead(mixed, Math.round(lead * rate)) : mixed;
}

/** Seconds of sound rendered before a range so effects have settled. */
const PREROLL_SECS = 1;

/** `buf` without its first `n` samples. */
function dropLead(buf: AudioBuffer, n: number): AudioBuffer {
  const len = Math.max(1, buf.length - n);
  const out = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: len, sampleRate: buf.sampleRate });
  for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(buf.getChannelData(ch).subarray(n, n + len), ch);
  return out;
}
