import { flicksToSeconds, type BlendMode, type ProjectView } from "@framewright/engine-wasm";

export interface VideoHit {
  clipId: string;
  mediaId: string;
  /** Time in the source file to show, seconds. */
  sourceSecs: number;
  /** Where the clip sits on the timeline, seconds. */
  clipStartSecs: number;
  clipEndSecs: number;
}

/**
 * The video clip seen at timeline time `t`: the top-most video track wins
 * (tracks are listed bottom first, so V2 covers V1).
 */
export function videoAt(view: ProjectView, t: number): VideoHit | null {
  for (let i = view.tracks.length - 1; i >= 0; i--) {
    const track = view.tracks[i]!;
    if (track.kind !== "video") continue;
    for (const c of track.clips) {
      const start = flicksToSeconds(c.start);
      const end = start + flicksToSeconds(c.duration);
      if (t >= start && t < end) {
        return {
          clipId: c.id,
          mediaId: c.media,
          sourceSecs: flicksToSeconds(c.sourceIn) + (t - start),
          clipStartSecs: start,
          clipEndSecs: end,
        };
      }
    }
  }
  return null;
}

export interface LayerHit extends VideoHit {
  /** 0..1 */
  opacity: number;
  blend: BlendMode;
}

/** Every video clip under `t`, bottom track first, as compositor layers. */
export function videoLayersAt(view: ProjectView, t: number): LayerHit[] {
  const out: LayerHit[] = [];
  for (const track of view.tracks) {
    if (track.kind !== "video") continue;
    for (const c of track.clips) {
      const start = flicksToSeconds(c.start);
      const end = start + flicksToSeconds(c.duration);
      if (t >= start && t < end) {
        out.push({
          clipId: c.id,
          mediaId: c.media,
          sourceSecs: flicksToSeconds(c.sourceIn) + (t - start),
          clipStartSecs: start,
          clipEndSecs: end,
          opacity: (c.opacity ?? 1000) / 1000,
          blend: c.blend ?? "normal",
        });
        break;
      }
    }
  }
  return out;
}

/** End of the last clip on any track, seconds. */
export function timelineEnd(view: ProjectView): number {
  let end = 0;
  for (const t of view.tracks) for (const c of t.clips) end = Math.max(end, flicksToSeconds(c.start + c.duration));
  return end;
}

/** Seconds -> "HH:MM:SS:FF" at the project frame rate. */
export function timecode(secs: number, fpsNum: number, fpsDen: number): string {
  const fps = fpsNum / fpsDen;
  const nominal = Math.round(fps);
  const frames = Math.floor(Math.max(0, secs) * fps + 1e-6);
  const ff = frames % nominal;
  const total = Math.floor(frames / nominal);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(total / 3600))}:${p(Math.floor(total / 60) % 60)}:${p(total % 60)}:${p(ff)}`;
}
