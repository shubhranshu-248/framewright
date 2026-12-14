import { create } from "zustand";
import { flicksToSeconds, IDENTITY_TRANSFORM, secondsToFlicks, type ClipMask, type Transform } from "@framewright/engine-wasm";
import { timelineEnd } from "../player/resolve";
import { useProject } from "./project";

/**
 * Screen recording: the screen (or a window or tab), the screen with the
 * camera, or the camera alone, recorded in the browser. The screen and the
 * camera are kept as two files so each can be cut, moved and sized on its
 * own; on stop both are imported and put at the end of the timeline, the
 * camera small in the lower right corner above the screen. Recordings are
 * written to the browser's private storage as they come in, so a long take
 * does not sit in memory.
 */
export type RecordMode = "screen" | "screen-camera" | "camera";

interface ScreenRecord {
  state: "idle" | "starting" | "recording" | "saving";
  mode: RecordMode;
  /** Record the microphone too. */
  mic: boolean;
  /** The camera in the corner as a round bubble (else its whole rectangle). */
  round: boolean;
  elapsed: number;
}

export const useScreenRecord = create<ScreenRecord>(() => ({ state: "idle", mode: "screen-camera", mic: true, round: true, elapsed: 0 }));

/** The best format this browser records: MP4 where it can (it opens anywhere), else WebM. */
export function pickMime(supported: (type: string) => boolean): { mime: string; ext: "mp4" | "webm" } | null {
  for (const mime of ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4"]) if (supported(mime)) return { mime, ext: "mp4" };
  for (const mime of ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]) if (supported(mime)) return { mime, ext: "webm" };
  return null;
}

/** Camera picture in the lower right: `size` of the frame's width, `margin` from the edges (frame fractions). */
export function cornerTransform(frameW: number, frameH: number, camW: number, camH: number, size = 0.28, margin = 0.03): Transform {
  // The camera picture is fitted inside the frame; at scale s it is s of that fitted size.
  const fit = Math.min(frameW / camW, frameH / camH);
  const fittedW = (camW * fit) / frameW;
  const fittedH = (camH * fit) / frameH;
  const scale = size / fittedW;
  const w = fittedW * scale;
  const h = fittedH * scale;
  // x moves right and y moves up, in thousandths of the frame.
  return { ...IDENTITY_TRANSFORM, scale: Math.round(scale * 1000), x: Math.round((0.5 - margin - w / 2) * 1000), y: Math.round(-(0.5 - margin * (frameW / frameH) - h / 2) * 1000) };
}

/** A circle as tall as the camera picture, centred on it (`camW` x `camH` picture). */
export function bubbleMask(camW: number, camH: number): ClipMask {
  const side = Math.min(camW, camH);
  return { shape: "ellipse", x: 500, y: 500, width: Math.round((side / camW) * 1000), height: Math.round((side / camH) * 1000), feather: 6, invert: false };
}

/** The round camera in the lower right: a circle `size` of the frame's width across, `margin` from the edges. */
export function bubbleTransform(frameW: number, frameH: number, camW: number, camH: number, size = 0.22, margin = 0.03): Transform {
  const fit = Math.min(frameW / camW, frameH / camH);
  // The circle is as wide as the picture's shorter side; as a share of the frame's width:
  const across = (Math.min(camW, camH) * fit) / frameW;
  const scale = size / across;
  const down = (size * frameW) / frameH;
  return { ...IDENTITY_TRANSFORM, scale: Math.round(scale * 1000), x: Math.round((0.5 - margin - size / 2) * 1000), y: Math.round(-(0.5 - margin * (frameW / frameH) - down / 2) * 1000) };
}

/** A recording written to private storage chunk by chunk (in memory where that storage is missing). */
class Sink {
  private parts: Blob[] = [];
  private writing: Promise<void> = Promise.resolve();
  private constructor(
    readonly name: string,
    private readonly handle: FileSystemFileHandle | null,
    private readonly writer: FileSystemWritableFileStream | null,
  ) {}

  static async open(name: string): Promise<Sink> {
    try {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("recordings", { create: true });
      const handle = await d.getFileHandle(`${Date.now()}-${name}`, { create: true });
      return new Sink(name, handle, await handle.createWritable());
    } catch {
      return new Sink(name, null, null);
    }
  }

  add(b: Blob): void {
    if (!this.writer) this.parts.push(b);
    else {
      const w = this.writer;
      this.writing = this.writing.then(() => w.write(b));
    }
  }

  async close(type: string): Promise<{ file: File; handle: FileSystemFileHandle | null }> {
    if (!this.writer || !this.handle) return { file: new File(this.parts, this.name, { type }), handle: null };
    await this.writing;
    await this.writer.close();
    return { file: new File([await this.handle.getFile()], this.name, { type }), handle: this.handle };
  }
}

interface Part {
  recorder: MediaRecorder;
  sink: Sink;
  done: Promise<void>;
  /** Camera size, for its corner. */
  size?: [number, number];
}

let take: { parts: Part[]; streams: MediaStream[]; ctx: AudioContext | null; timer: number; mime: string; kind: "screen" | "camera" } | null = null;

function record(stream: MediaStream, sink: Sink, mime: string): Part {
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  const done = new Promise<void>((resolve) => {
    recorder.ondataavailable = (e) => {
      if (e.data.size) sink.add(e.data);
    };
    recorder.onstop = () => resolve();
  });
  recorder.start(1000);
  return { recorder, sink, done };
}

export async function startScreenRecord(): Promise<void> {
  const { state, mode, mic } = useScreenRecord.getState();
  if (state !== "idle" || !useProject.getState().session) return;
  const format = typeof MediaRecorder === "undefined" ? null : pickMime((t) => MediaRecorder.isTypeSupported(t));
  if (!format) {
    useProject.setState({ notice: "This browser cannot record video" });
    return;
  }
  useScreenRecord.setState({ state: "starting", elapsed: 0 });
  const streams: MediaStream[] = [];
  let ctx: AudioContext | null = null;
  try {
    const screen = mode === "camera" ? null : await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
    if (screen) streams.push(screen);
    const wantCamera = mode !== "screen";
    const user = wantCamera || mic ? await navigator.mediaDevices.getUserMedia({ video: wantCamera ? { width: 1280, height: 720 } : false, audio: mic }) : null;
    if (user) streams.push(user);
    // One sound for the take: the microphone and the shared screen's sound, mixed.
    const sounds = streams.flatMap((s) => s.getAudioTracks());
    let audio: MediaStreamTrack[] = sounds;
    if (sounds.length > 1) {
      ctx = new AudioContext();
      const out = ctx.createMediaStreamDestination();
      for (const t of sounds) ctx.createMediaStreamSource(new MediaStream([t])).connect(out);
      audio = out.stream.getAudioTracks();
    }
    const n = useProject.getState().session!.view().media.filter((m) => /^(Screen|Camera) recording /.test(m.name)).length + 1;
    const parts: Part[] = [];
    const main = screen ?? user!;
    const mainName = `${screen ? "Screen" : "Camera"} recording ${n}.${format.ext}`;
    parts.push(record(new MediaStream([...main.getVideoTracks(), ...audio]), await Sink.open(mainName), format.mime));
    if (screen && wantCamera && user) {
      const cam = user.getVideoTracks()[0];
      if (cam) {
        const part = record(new MediaStream([cam]), await Sink.open(`Camera recording ${n}.${format.ext}`), format.mime);
        const s = cam.getSettings();
        part.size = [s.width ?? 1280, s.height ?? 720];
        parts.push(part);
      }
    }
    // Stopping the share from the browser's own bar ends the take too.
    screen?.getVideoTracks()[0]?.addEventListener("ended", () => void stopScreenRecord());
    const started = performance.now();
    const timer = window.setInterval(() => useScreenRecord.setState({ elapsed: (performance.now() - started) / 1000 }), 250);
    take = { parts, streams, ctx, timer, mime: format.mime, kind: screen ? "screen" : "camera" };
    useScreenRecord.setState({ state: "recording" });
  } catch (e) {
    streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    void ctx?.close();
    useScreenRecord.setState({ state: "idle" });
    const why = e instanceof DOMException && e.name === "NotAllowedError" ? "sharing was not allowed" : e instanceof Error ? e.message : String(e);
    useProject.setState({ notice: `Could not record: ${why}` });
  }
}

/** Stop, import and place the take. Returns the clips added (screen or camera first). */
export async function stopScreenRecord(): Promise<string[]> {
  const t = take;
  if (!t || useScreenRecord.getState().state !== "recording") return [];
  take = null;
  useScreenRecord.setState({ state: "saving" });
  window.clearInterval(t.timer);
  for (const p of t.parts) if (p.recorder.state !== "inactive") p.recorder.stop();
  await Promise.all(t.parts.map((p) => p.done));
  t.streams.forEach((s) => s.getTracks().forEach((x) => x.stop()));
  void t.ctx?.close();
  try {
    const session = useProject.getState().session;
    if (!session) return [];
    const type = t.mime.split(";")[0]!;
    const kept = await Promise.all(t.parts.map((p) => p.sink.close(type)));
    const { importFiles } = await import("./import");
    const out = await importFiles(
      kept.map((k) => k.file),
      kept.map((k) => k.handle),
    );
    if (out.added.length < kept.length) throw new Error(out.failed[0]?.reason ?? "the recording could not be read");
    const view = session.view();
    const at = secondsToFlicks(timelineEnd(view));
    const clips: string[] = [];
    const videoTracks = view.tracks.filter((x) => x.kind === "video");
    const free = (skip: string[]) => videoTracks.find((x) => !skip.includes(x.id) && !(x as { locked?: boolean }).locked && x.clips.every((c) => c.start + c.duration <= at))?.id;
    const used: string[] = [];
    out.added.forEach((media, i) => {
      const m = session.view().media.find((x) => x.id === media)!;
      const track = free(used) ?? session.addNextTrack("video");
      used.push(track);
      const clip = session.insertClip(track, media, at, 0, m.duration);
      clips.push(clip);
      const size = t.parts[i]?.size;
      if (i > 0 && size) {
        const v = session.view();
        if (useScreenRecord.getState().round) {
          session.setClipTransform(clip, bubbleTransform(v.width, v.height, size[0], size[1]));
          session.setClipMask(clip, bubbleMask(size[0], size[1]));
        } else session.setClipTransform(clip, cornerTransform(v.width, v.height, size[0], size[1]));
      }
    });
    const secs = flicksToSeconds(session.view().media.find((x) => x.id === out.added[0])!.duration);
    useProject.setState({ notice: `Recorded ${secs.toFixed(1)} s of ${t.kind === "screen" ? "screen" : "camera"}${clips.length > 1 ? " with the camera in the corner" : ""}` });
    return clips;
  } catch (e) {
    useProject.setState({ notice: `Could not keep the recording: ${e instanceof Error ? e.message : String(e)}` });
    return [];
  } finally {
    useScreenRecord.setState({ state: "idle", elapsed: 0 });
  }
}
