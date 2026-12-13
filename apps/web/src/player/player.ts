import { ALL_FORMATS, AudioBufferSink, BlobSource, CanvasSink, Input, type WrappedCanvas } from "mediabunny";
import { cutoutExact, cutoutNow } from "./mattes";
import { facesExact, facesNow } from "./faces";
import { onPictureLoaded } from "./pictures";
import type { ClipQualifier, Grade, ProjectView, Transform } from "@framewright/engine-wasm";
import { AudioEngine, audioClipsFrom, type MixBusSpec, type TrackFx } from "./audio";
import { acquireCompositor, releaseCompositor, type Compositor, type Layer } from "./compositor";
import { frameSecs, timelineEnd, videoLayersAt, type LayerHit } from "./resolve";
import { copyCanvas, reverseFrames } from "./reverse";
import { drawnImage, isDrawn } from "./title";

/**
 * Program viewer playback (P3-01..03). Every video clip under the playhead
 * is decoded with WebCodecs (Mediabunny CanvasSink, proxy first) and the
 * layers are blended by the compositor (WebGPU, 2D fallback) with each
 * clip's opacity and blend mode. When the timeline has sound, the audio
 * clock (what the listener hears, audio.ts) paces the picture; a silent
 * timeline uses the wall clock.
 */
export type SourceResolver = (mediaFingerprint: string) => Promise<{ blob: Blob; proxy: boolean } | null>;

interface Source {
  input: Input;
  /** Null for audio-only files. */
  sink: CanvasSink | null;
  audio: AudioBufferSink | null;
  proxy: boolean;
}

/** Decoded frames of one clip, a few ahead of the playhead. */
interface Stream {
  clipId: string;
  it: AsyncGenerator<WrappedCanvas, void, unknown>;
  queue: WrappedCanvas[];
  /** Frame on screen for this layer. */
  shown: WrappedCanvas | null;
  done: boolean;
  pumping: boolean;
}

const QUEUE_MAX = 4;

export interface PlayerState {
  t: number;
  playing: boolean;
  /** True when a frame on screen came from a proxy. */
  proxy: boolean;
  /** A clip under the playhead has no file this session. */
  offline: boolean;
  /** "webgpu" or "2d" once the viewer is ready. */
  renderer: Compositor["kind"] | null;
  /** Shuttle speed (J/K/L): 1 while playing normally, 0 when stopped, negative in reverse. */
  rate: number;
}

/** Fastest shuttle speed, either way. */
export const SHUTTLE_MAX = 8;

/**
 * J/K/L as in every editor: L plays forward and each press doubles the speed,
 * J does the same in reverse, K stops. Pressing the other direction first
 * drops back to 1x that way.
 */
export function nextShuttleRate(current: number, key: "j" | "k" | "l"): number {
  if (key === "k") return 0;
  if (key === "l") return current <= 0 ? 1 : Math.min(current * 2, SHUTTLE_MAX);
  return current >= 0 ? -1 : Math.max(current * 2, -SHUTTLE_MAX);
}

export class Player {
  private t = 0;
  private playing = false;
  private startWall = 0;
  private startT = 0;
  private raf = 0;
  private streams = new Map<string, Stream>();
  private sources = new Map<string, Promise<Source | null>>();
  private seekToken = 0;
  private readonly audio = new AudioEngine();
  private audioClock = false;
  private compositor: Compositor | null = null;
  private readonly ready: Promise<void>;
  private state: PlayerState = { t: 0, playing: false, proxy: false, offline: false, renderer: null, rate: 0 };
  private shuttleRate = 0;
  private shuttleRaf = 0;
  private listeners = new Set<(s: PlayerState) => void>();
  /** While it returns a range (seconds), playback repeats it. */
  private loop: () => readonly [number, number] | null = () => null;

  /** Frames composited while playing, and frames skipped because they were late. */
  readonly stats = { drawn: 0, skipped: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly getView: () => ProjectView | null,
    private readonly resolve: SourceResolver,
    private readonly fingerprintOf: (mediaId: string) => string | null,
  ) {
    this.ready = acquireCompositor(canvas).then((c) => {
      this.compositor = c;
      this.emit({ renderer: c.kind });
      this.compose([]);
    });
    // A still picture finished loading: draw it.
    this.offPicture = onPictureLoaded(() => {
      this.lastLayerKey = "";
      this.refresh();
    });
  }

  private readonly offPicture: () => void;

  subscribe(fn: (s: PlayerState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  get time(): number {
    return this.t;
  }

  toggle(): void {
    if (this.playing || this.shuttleRate !== 0) this.pause();
    else this.play();
  }

  /** Repeat a range while playing; the function is asked again on every pass. */
  setLoop(range: () => readonly [number, number] | null): void {
    this.loop = range;
  }

  get rate(): number {
    return this.playing ? 1 : this.shuttleRate;
  }

  /**
   * Play at `rate` times speed (negative plays backwards). 1 is normal
   * playback with sound; any other speed scrubs silently, drawing the newest
   * frame it can decode, and stops at either end of the timeline.
   */
  shuttle(rate: number): void {
    if (rate === 1) {
      this.stopShuttle();
      this.play();
      return;
    }
    if (this.playing) this.pause();
    this.stopShuttle();
    const view = this.getView();
    if (rate === 0 || !view) {
      this.emit({});
      return;
    }
    if (rate > 0 && this.t >= timelineEnd(view) - 1e-3) this.t = 0;
    this.shuttleRate = rate;
    let last = performance.now();
    let drawing = false;
    const tick = () => {
      if (this.shuttleRate !== rate) return;
      const now = performance.now();
      const v = this.getView();
      if (!v) return this.shuttle(0);
      const end = timelineEnd(v);
      this.t = Math.min(end, Math.max(0, this.t + ((now - last) / 1000) * rate));
      last = now;
      if (!drawing) {
        drawing = true;
        void this.drawStill().finally(() => {
          drawing = false;
        });
      }
      if ((rate < 0 && this.t <= 0) || (rate > 0 && this.t >= end)) {
        this.stopShuttle();
        void this.drawStill();
        this.emit({});
        return;
      }
      this.emit({});
      this.shuttleRaf = requestAnimationFrame(tick);
    };
    this.shuttleRaf = requestAnimationFrame(tick);
    this.emit({});
  }

  private stopShuttle(): void {
    this.shuttleRate = 0;
    cancelAnimationFrame(this.shuttleRaf);
  }

  play(): void {
    const view = this.getView();
    this.stopShuttle();
    if (!view || this.playing) return;
    if (this.t >= timelineEnd(view) - 1e-3) this.t = 0;
    const loop = this.loop();
    if (loop && (this.t < loop[0] || this.t >= loop[1] - 1e-3)) this.t = loop[0];
    this.playing = true;
    this.startT = this.t;
    this.startWall = performance.now();
    const clips = audioClipsFrom(view, this.t);
    this.audioClock = clips.length > 0;
    if (this.audioClock) {
      void this.audio.start(clips, this.t, async (id) => (await this.source(id))?.audio ?? null);
    }
    this.emit({});
    const tick = () => {
      if (!this.playing) return;
      // Audio is the master clock when the timeline has sound.
      const heard = this.audioClock ? this.audio.heardTime() : null;
      this.t = heard ?? this.startT + (performance.now() - this.startWall) / 1000;
      const v = this.getView();
      const loop = v ? this.loop() : null;
      if (loop && this.t >= loop[1]) {
        // Go round again: restart from the top so sound is scheduled afresh.
        this.pause();
        this.t = loop[0];
        this.play();
        return;
      }
      if (!v || this.t >= timelineEnd(v)) {
        this.t = v ? timelineEnd(v) : 0;
        this.pause();
        return;
      }
      void this.drawPlaying(v);
      this.emit({});
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  pause(): void {
    this.stopShuttle();
    this.playing = false;
    this.audio.stop();
    cancelAnimationFrame(this.raf);
    void this.closeStreams(new Set());
    this.emit({});
  }

  /** Show the frame at `t` (seconds). Rapid calls only draw the latest. */
  async seek(t: number): Promise<void> {
    const wasPlaying = this.playing;
    if (wasPlaying || this.shuttleRate !== 0) this.pause();
    this.t = Math.max(0, t);
    this.emit({});
    await this.drawStill();
    if (wasPlaying) this.play();
  }

  /** Peak meters of the master and each track (dBFS), for the Audio page. */
  meters() {
    return this.audio.meters();
  }

  /** Change a track's EQ or compressor while playing; the project value is set separately. */
  setTrackFx(trackId: string, fx: TrackFx): void {
    this.audio.setTrackFx(trackId, fx);
  }

  /** Move a track fader while playing; the project value is set separately. */
  setMixBus(spec: MixBusSpec): void {
    this.audio.setMixBus(spec);
  }

  setTrackGain(trackId: string, level: number): void {
    this.audio.setTrackGain(trackId, level);
  }

  /** Move a track's pan (-1 left to 1 right) while playing. */
  setTrackPan(trackId: string, pan: number): void {
    this.audio.setTrackPan(trackId, pan);
  }

  private gradePreview: { clipId: string; grade: Grade } | null = null;

  /**
   * Show a clip with a colour grade that is not saved yet (a slider being
   * dragged); null goes back to the project's own values.
   */
  previewGrade(clipId: string | null, grade: Grade | null): void {
    this.gradePreview = clipId && grade ? { clipId, grade } : null;
    if (!this.playing) void this.drawStill();
  }

  private transformPreview: { clipId: string; transform: Transform } | null = null;

  /** Show a clip with a position, size, rotation or crop that is not saved yet. */
  previewTransform(clipId: string | null, transform: Transform | null): void {
    this.transformPreview = clipId && transform ? { clipId, transform } : null;
    if (!this.playing) void this.drawStill();
  }

  private qualifierPreview: { clipId: string; qualifier: ClipQualifier | null; highlight: boolean } | null = null;

  /**
   * Show a clip with a qualifier that is not saved yet, or (highlight) show
   * what the qualifier picks; null goes back to the project's own values.
   */
  previewQualifier(clipId: string | null, qualifier: ClipQualifier | null, highlight = false): void {
    this.qualifierPreview = clipId ? { clipId, qualifier, highlight } : null;
    if (!this.playing) void this.drawStill();
  }

  private layersAt(view: ProjectView, t: number): LayerHit[] {
    const hits = videoLayersAt(view, t);
    const g = this.gradePreview;
    const tf = this.transformPreview;
    const q = this.qualifierPreview;
    return hits.map((h) => ({
      ...h,
      ...(g && h.clipId === g.clipId ? { grade: g.grade } : {}),
      ...(tf && h.clipId === tf.clipId ? { transform: tf.transform } : {}),
      ...(q && h.clipId === q.clipId ? { qualifier: q.qualifier ?? undefined, highlight: q.highlight && !!q.qualifier } : {}),
    }));
  }

  /** Redraw after the project changed (edit, undo). */
  refresh(): void {
    if (!this.playing) void this.drawStill();
  }

  private disposed = false;
  private lastLayerKey = "";

  dispose(): void {
    this.offPicture();
    this.disposed = true;
    this.seekToken++;
    this.pause();
    this.audio.dispose();
    for (const p of this.sources.values()) void p.then((s) => s?.input.dispose());
    this.sources.clear();
    this.listeners.clear();
    releaseCompositor(this.canvas);
  }

  private emit(patch: Partial<PlayerState>): void {
    this.state = { ...this.state, ...patch, t: this.t, playing: this.playing, rate: this.rate };
    for (const l of this.listeners) l(this.state);
  }

  private source(mediaId: string): Promise<Source | null> {
    const fp = this.fingerprintOf(mediaId);
    if (!fp) return Promise.resolve(null);
    let p = this.sources.get(fp);
    if (!p) {
      p = (async () => {
        const src = await this.resolve(fp);
        if (!src) return null;
        const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
        const [track, audioTrack] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
        if (!track && !audioTrack) return null;
        const sink = track
          ? new CanvasSink(track, { width: this.canvas.width, height: this.canvas.height, fit: "contain", poolSize: QUEUE_MAX + 2 })
          : null;
        const audio = audioTrack && (await audioTrack.canDecode().catch(() => false)) ? new AudioBufferSink(audioTrack) : null;
        return { input, sink, audio, proxy: src.proxy };
      })();
      this.sources.set(fp, p);
      // A proxy that appears later should be used: forget misses.
      void p.then((s) => {
        if (!s) this.sources.delete(fp);
      });
    }
    return p;
  }

  private compose(layers: Layer[]): void {
    // The canvas is shared with any newer Player; a disposed one must not draw.
    if (this.disposed) return;
    this.compositor?.render(layers);
    // Scopes copy the frame now, in the same task, while a WebGPU canvas
    // still holds it.
    if (this.compositor) for (const tap of this.taps) tap(this.canvas);
  }

  private readonly taps = new Set<(canvas: HTMLCanvasElement) => void>();

  /** Called with the viewer canvas after each frame is drawn; returns an unsubscribe. */
  onFrame(tap: (canvas: HTMLCanvasElement) => void): () => void {
    this.taps.add(tap);
    return () => this.taps.delete(tap);
  }

  private async drawStill(): Promise<void> {
    const token = ++this.seekToken;
    await this.ready;
    const view = this.getView();
    const hits = view ? this.layersAt(view, this.t) : [];
    const srcs = await Promise.all(hits.map((h) => (isDrawn(h) ? Promise.resolve(null) : this.source(h.mediaId))));
    if (token !== this.seekToken) return;
    const frames = await Promise.all(hits.map((h, i) => srcs[i]?.sink?.getCanvas(frameSecs(h)) ?? Promise.resolve(null)));
    if (token !== this.seekToken) return;
    const cut = await Promise.all(hits.map((h, i) => (frames[i] && (h.cutout || h.faces) ? facesExact(frames[i]!.canvas, h.faces?.name, h.faces?.amount ?? 0, frames[i]!.timestamp, `stillf:${h.clipId}`).then((f) => cutoutExact(f, h.cutout, frames[i]!.timestamp, `still:${h.clipId}`)) : null)));
    if (token !== this.seekToken) return;
    const layers: Layer[] = [];
    hits.forEach((h, i) => {
      const image = isDrawn(h) ? drawnImage(h, this.canvas.width, this.canvas.height) : (cut[i] ?? frames[i]?.canvas);
      if (image) layers.push({ image, opacity: h.opacity, blend: h.blend, grade: h.grade, transform: h.transform, lut: h.lut, key: h.key, lumaKey: h.lumaKey, adjust: h.adjust, time: h.sourceSecs, effects: h.effects, mask: h.mask, curves: h.curves, qualifier: h.qualifier, highlight: h.highlight });
    });
    this.compose(layers);
    this.emit({ proxy: srcs.some((s) => s?.proxy), offline: srcs.some((s, i) => s === null && !isDrawn(hits[i]!)) });
  }

  private async drawPlaying(view: ProjectView): Promise<void> {
    if (!this.compositor) return;
    const hits = this.layersAt(view, this.t);
    const live = new Set(hits.map((h) => h.clipId));
    void this.closeStreams(live);
    const layers: Layer[] = [];
    // Redraw when a layer appears, goes, fades, moves or types on, even if no new frame came.
    const key = hits.map((h) => `${h.clipId}:${h.title?.text.length ?? ""}:${h.opacity.toFixed(3)}:${h.grade ? Object.values(h.grade).join(",") : ""}:${h.transform ? Object.values(h.transform).join(",") : ""}`).join("|");
    let changed = key !== this.lastLayerKey;
    this.lastLayerKey = key;
    for (const hit of hits) {
      if (isDrawn(hit)) {
        const image = drawnImage(hit, this.canvas.width, this.canvas.height);
        if (image) layers.push({ image, opacity: hit.opacity, blend: hit.blend, grade: hit.grade, transform: hit.transform, lut: hit.lut, key: hit.key, lumaKey: hit.lumaKey, adjust: hit.adjust, time: hit.sourceSecs, effects: hit.effects, mask: hit.mask, curves: hit.curves, qualifier: hit.qualifier, highlight: hit.highlight });
        continue;
      }
      const s = this.streams.get(hit.clipId) ?? (await this.openStream(hit));
      if (!this.playing) return;
      if (!s) continue;
      // Drop frames that are already over, keep the newest one that is due.
      let next: WrappedCanvas | null = null;
      while (s.queue.length > 0 && s.queue[0]!.timestamp <= hit.sourceSecs + 1e-4) {
        if (next) this.stats.skipped++;
        next = s.queue.shift()!;
      }
      if (next) {
        s.shown = next;
        changed = true;
      }
      if (s.shown) layers.push({ image: cutoutNow(facesNow(s.shown.canvas, hit.faces?.name, hit.faces?.amount ?? 0, s.shown.timestamp, `playf:${hit.clipId}`), hit.cutout, s.shown.timestamp, `play:${hit.clipId}`), opacity: hit.opacity, blend: hit.blend, grade: hit.grade, transform: hit.transform, lut: hit.lut, key: hit.key, lumaKey: hit.lumaKey, adjust: hit.adjust, time: hit.sourceSecs, effects: hit.effects, mask: hit.mask, curves: hit.curves, qualifier: hit.qualifier, highlight: hit.highlight });
      this.pump(s);
    }
    if (changed || layers.length === 0) {
      this.compose(layers);
      if (changed) this.stats.drawn++;
    }
  }

  private async openStream(hit: LayerHit): Promise<Stream | null> {
    const src = await this.source(hit.mediaId);
    if (!this.playing) return null;
    if (!src?.sink) {
      this.emit({ offline: !src });
      return null;
    }
    const existing = this.streams.get(hit.clipId);
    if (existing) return existing;
    // A held frame (speed 0) still needs its one picture decoded.
    const endSource = hit.sourceSecs + Math.max((hit.clipEndSecs - this.t) * hit.speed, hit.speed === 0 ? 0.1 : 0);
    const s: Stream = {
      clipId: hit.clipId,
      it: hit.reversed
        ? (reverseFrames((a, b) => src.sink!.canvases(a, b), hit.mediaSecs ?? 0, hit.sourceSecs, endSource, copyCanvas) as AsyncGenerator<WrappedCanvas, void, unknown>)
        : src.sink.canvases(hit.sourceSecs, endSource),
      queue: [],
      shown: null,
      done: false,
      pumping: false,
    };
    this.streams.set(hit.clipId, s);
    this.emit({ proxy: src.proxy, offline: false });
    return s;
  }

  private pump(s: Stream): void {
    if (s.pumping || s.done || s.queue.length >= QUEUE_MAX) return;
    s.pumping = true;
    void (async () => {
      try {
        while (!s.done && s.queue.length < QUEUE_MAX && this.streams.get(s.clipId) === s) {
          const r = await s.it.next();
          if (r.done) s.done = true;
          else s.queue.push(r.value);
        }
      } finally {
        s.pumping = false;
      }
    })();
  }

  /** Close every stream whose clip is not in `keep`. */
  private async closeStreams(keep: Set<string>): Promise<void> {
    for (const [id, s] of this.streams) {
      if (keep.has(id)) continue;
      this.streams.delete(id);
      await s.it.return(undefined).catch(() => {});
    }
  }
}
