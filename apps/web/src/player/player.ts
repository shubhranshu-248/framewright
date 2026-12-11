import { ALL_FORMATS, AudioBufferSink, BlobSource, CanvasSink, Input, type WrappedCanvas } from "mediabunny";
import { AudioEngine, audioClipsFrom } from "./audio";
import type { ProjectView } from "@framewright/engine-wasm";
import { timelineEnd, videoAt, type VideoHit } from "./resolve";

/**
 * Program viewer playback, first cut (P3-01): the top video clip under the
 * playhead is decoded with WebCodecs (Mediabunny CanvasSink, proxy first)
 * and drawn on a 2D canvas. When the timeline has sound, the audio clock
 * (what the listener hears, audio.ts) paces the video; a silent timeline
 * uses the wall clock. The WebGPU compositor (layers, effects) replaces the
 * 2D draw in the next card; the public surface stays the same.
 */
export type SourceResolver = (mediaFingerprint: string) => Promise<{ blob: Blob; proxy: boolean } | null>;

interface Source {
  input: Input;
  /** Null for audio-only files. */
  sink: CanvasSink | null;
  audio: AudioBufferSink | null;
  proxy: boolean;
}

interface Stream {
  clipId: string;
  it: AsyncGenerator<WrappedCanvas, void, unknown>;
  queue: WrappedCanvas[];
  done: boolean;
  pumping: boolean;
}

const QUEUE_MAX = 4;

export interface PlayerState {
  t: number;
  playing: boolean;
  /** True when the frame on screen came from a proxy. */
  proxy: boolean;
  /** Clip under the playhead has no file this session. */
  offline: boolean;
}

export class Player {
  private t = 0;
  private playing = false;
  private startWall = 0;
  private startT = 0;
  private raf = 0;
  private stream: Stream | null = null;
  private sources = new Map<string, Promise<Source | null>>();
  private seekToken = 0;
  private lastShownClip: string | null = null;
  private readonly audio = new AudioEngine();
  private audioClock = false;
  private state: PlayerState = { t: 0, playing: false, proxy: false, offline: false };
  private listeners = new Set<(s: PlayerState) => void>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly getView: () => ProjectView | null,
    private readonly resolve: SourceResolver,
    private readonly fingerprintOf: (mediaId: string) => string | null,
  ) {}

  subscribe(fn: (s: PlayerState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  get time(): number {
    return this.t;
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  play(): void {
    const view = this.getView();
    if (!view || this.playing) return;
    if (this.t >= timelineEnd(view) - 1e-3) this.t = 0;
    this.playing = true;
    this.startT = this.t;
    this.startWall = performance.now();
    this.stream = null;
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
    this.playing = false;
    this.audio.stop();
    cancelAnimationFrame(this.raf);
    void this.closeStream();
    this.emit({});
  }

  /** Show the frame at `t` (seconds). Rapid calls only draw the latest. */
  async seek(t: number): Promise<void> {
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.t = Math.max(0, t);
    this.emit({});
    await this.drawStill();
    if (wasPlaying) this.play();
  }

  /** Redraw after the project changed (edit, undo). */
  refresh(): void {
    if (!this.playing) void this.drawStill();
  }

  dispose(): void {
    this.pause();
    this.audio.dispose();
    for (const p of this.sources.values()) void p.then((s) => s?.input.dispose());
    this.sources.clear();
    this.listeners.clear();
  }

  private emit(patch: Partial<PlayerState>): void {
    this.state = { ...this.state, ...patch, t: this.t, playing: this.playing };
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

  private async drawStill(): Promise<void> {
    const token = ++this.seekToken;
    const view = this.getView();
    const hit = view ? videoAt(view, this.t) : null;
    if (!hit) {
      this.clear();
      this.emit({ offline: false });
      return;
    }
    const src = await this.source(hit.mediaId);
    if (token !== this.seekToken) return;
    if (!src) {
      this.clear();
      this.emit({ offline: true });
      return;
    }
    if (!src.sink) return;
    const frame = await src.sink.getCanvas(hit.sourceSecs);
    if (token !== this.seekToken || !frame) return;
    this.draw(frame);
    this.emit({ proxy: src.proxy, offline: false });
  }

  private async drawPlaying(view: ProjectView): Promise<void> {
    const hit = videoAt(view, this.t);
    if (!hit) {
      if (this.lastShownClip !== null) this.clear();
      this.lastShownClip = null;
      return;
    }
    if (!this.stream || this.stream.clipId !== hit.clipId) await this.openStream(hit);
    const s = this.stream;
    if (!s || s.clipId !== hit.clipId) return;
    // Drop frames that are already over, draw the newest one that is due.
    let show: WrappedCanvas | null = null;
    while (s.queue.length > 0 && s.queue[0]!.timestamp <= hit.sourceSecs + 1e-4) {
      if (show) this.stats.skipped++;
      show = s.queue.shift()!;
    }
    if (show) {
      this.draw(show);
      this.lastShownClip = hit.clipId;
    }
    this.pump(s);
  }

  private async openStream(hit: VideoHit): Promise<void> {
    await this.closeStream();
    const src = await this.source(hit.mediaId);
    if (!this.playing) return;
    if (!src || !src.sink) {
      this.clear();
      this.emit({ offline: !src });
      this.stream = { clipId: hit.clipId, it: (async function* () {})(), queue: [], done: true, pumping: false };
      return;
    }
    const endSource = hit.sourceSecs + (hit.clipEndSecs - this.t);
    this.stream = { clipId: hit.clipId, it: src.sink.canvases(hit.sourceSecs, endSource), queue: [], done: false, pumping: false };
    this.emit({ proxy: src.proxy, offline: false });
  }

  private pump(s: Stream): void {
    if (s.pumping || s.done || s.queue.length >= QUEUE_MAX) return;
    s.pumping = true;
    void (async () => {
      try {
        while (!s.done && s.queue.length < QUEUE_MAX && this.stream === s) {
          const r = await s.it.next();
          if (r.done) s.done = true;
          else s.queue.push(r.value);
        }
      } finally {
        s.pumping = false;
      }
    })();
  }

  private async closeStream(): Promise<void> {
    const s = this.stream;
    this.stream = null;
    if (s) await s.it.return(undefined).catch(() => {});
  }

  /** Frames drawn while playing, and frames skipped because they were late. */
  readonly stats = { drawn: 0, skipped: 0 };

  private draw(w: WrappedCanvas): void {
    if (this.playing) this.stats.drawn++;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(w.canvas, 0, 0, this.canvas.width, this.canvas.height);
  }

  private clear(): void {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }
}
