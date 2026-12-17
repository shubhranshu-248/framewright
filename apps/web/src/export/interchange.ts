import { FLICKS_PER_SECOND, type ClipView, type MediaView, type ProjectView, type TrackView } from "@framewright/engine-wasm";

/**
 * Hand the edit to another editor: an OpenTimelineIO (.otio) file with every
 * track, or a CMX 3600 EDL of one video track. Both list cuts only, with each
 * clip's media file by name, so the other app relinks the same files; titles,
 * grades and effects stay in Framewright.
 */

/** Timeline frames per second as a number (29.97 for 30000/1001). */
export function frameRate(view: Pick<ProjectView, "fpsNum" | "fpsDen">): number {
  return view.fpsNum / view.fpsDen;
}

/** Flicks to whole frames at the project rate. */
export function toFrames(flicks: number, view: Pick<ProjectView, "fpsNum" | "fpsDen">): number {
  return Math.round((flicks * view.fpsNum) / (view.fpsDen * FLICKS_PER_SECOND));
}

function rt(frames: number, rate: number) {
  return { OTIO_SCHEMA: "RationalTime.1", rate, value: frames };
}

function range(start: number, duration: number, rate: number) {
  return { OTIO_SCHEMA: "TimeRange.1", duration: rt(duration, rate), start_time: rt(start, rate) };
}

/** Where a clip's picture comes from in its media, in frames (reversed clips mapped to real media time). */
export function sourceFrames(clip: ClipView, media: MediaView | undefined, view: Pick<ProjectView, "fpsNum" | "fpsDen">): { start: number; length: number } {
  const speed = (clip.speed ?? 1000) / 1000;
  const used = clip.freeze ? 0 : clip.duration * speed;
  let inF = clip.sourceIn;
  if (clip.reversed && media) inF = Math.max(0, media.duration - clip.sourceIn - used);
  return { start: toFrames(inF, view), length: toFrames(used, view) };
}

function mediaName(view: ProjectView, clip: ClipView): string {
  if (clip.title) return clip.title.text.split("\n")[0]!.trim() || "Title";
  if (clip.adjustment) return "Adjustment layer";
  return view.media.find((m) => m.id === clip.media)?.name ?? "Missing media";
}

function otioClip(view: ProjectView, clip: ClipView, rate: number) {
  const media = view.media.find((m) => m.id === clip.media);
  const dur = toFrames(clip.duration, view);
  const src = sourceFrames(clip, media, view);
  const effects: object[] = [];
  const speed = (clip.speed ?? 1000) / 1000;
  if (clip.freeze) effects.push({ OTIO_SCHEMA: "FreezeFrame.1", name: "Freeze frame", effect_name: "FreezeFrame", time_scalar: 0, metadata: {} });
  else if (speed !== 1 || clip.reversed) effects.push({ OTIO_SCHEMA: "LinearTimeWarp.1", name: "Speed", effect_name: "LinearTimeWarp", time_scalar: clip.reversed ? -speed : speed, metadata: {} });
  const reference = clip.title || !media
    ? { OTIO_SCHEMA: "MissingReference.1", name: "", available_range: null, metadata: {} }
    : {
        OTIO_SCHEMA: "ExternalReference.1",
        name: media.name,
        target_url: encodeURI(media.name),
        available_range: media.still ? null : range(0, toFrames(media.duration, view), rate),
        metadata: {},
      };
  return {
    OTIO_SCHEMA: "Clip.2",
    name: clip.name || mediaName(view, clip),
    source_range: range(src.start, dur, rate),
    effects,
    markers: [],
    enabled: true,
    media_references: { DEFAULT_MEDIA: reference },
    active_media_reference_key: "DEFAULT_MEDIA",
    metadata: { framewright: { id: clip.id, ...(clip.title ? { title: clip.title.text } : {}) } },
  };
}

function gap(frames: number, rate: number) {
  return { OTIO_SCHEMA: "Gap.1", name: "", source_range: range(0, frames, rate), effects: [], markers: [], enabled: true, metadata: {} };
}

function otioTrack(view: ProjectView, track: TrackView, rate: number) {
  const children: object[] = [];
  let at = 0;
  const clips = [...track.clips].sort((a, b) => a.start - b.start);
  for (const clip of clips) {
    const start = toFrames(clip.start, view);
    const dur = toFrames(clip.duration, view);
    if (dur <= 0) continue;
    const dissolve = Math.min(dur, toFrames(clip.dissolve, view));
    if (start > at) children.push(gap(start - at, rate));
    else if (dissolve > 0 && children.length > 0 && start === at) {
      // A dissolve starts on this clip's first frame and runs into it.
      children.push({ OTIO_SCHEMA: "Transition.1", name: "Dissolve", transition_type: "SMPTE_Dissolve", in_offset: rt(0, rate), out_offset: rt(dissolve, rate), metadata: {} });
    }
    // Clips never overlap on a track; one that starts early (rounding) is trimmed at its head.
    const skip = Math.max(0, at - start);
    const c = otioClip(view, clip, rate);
    if (skip > 0) {
      c.source_range = range(c.source_range.start_time.value + skip, dur - skip, rate);
    }
    if (dur - skip > 0) children.push(c);
    at = Math.max(at, start + dur);
  }
  return {
    OTIO_SCHEMA: "Track.1",
    name: track.name,
    kind: track.kind === "video" ? "Video" : "Audio",
    source_range: null,
    effects: [],
    markers: [],
    enabled: !(track.kind === "video" ? track.hidden : track.muted),
    children,
    metadata: {},
  };
}

/**
 * Video clips carry their own sound; other editors keep sound on audio
 * tracks, so each video track with sound gets a matching audio track.
 */
export function linkedSound(view: ProjectView): TrackView[] {
  const out: TrackView[] = [];
  for (const t of view.tracks) {
    if (t.kind !== "video") continue;
    const clips = t.clips.filter((c) => !c.title && !c.silent && !c.muted && !c.freeze && view.media.find((m) => m.id === c.media)?.hasAudio);
    if (clips.length > 0) out.push({ ...t, kind: "audio", name: `${t.name} sound`, muted: t.muted, clips });
  }
  return out;
}

/** The whole timeline as OpenTimelineIO JSON (Resolve, Premiere, Avid and others import it). */
export function toOtio(view: ProjectView): string {
  const rate = frameRate(view);
  // OTIO stacks list the bottom track first, as Framewright's view does.
  const video = view.tracks.filter((t) => t.kind === "video");
  const audio = view.tracks.filter((t) => t.kind === "audio");
  const markers = (view.markers ?? []).map((m) => ({
    OTIO_SCHEMA: "Marker.2",
    name: m.name,
    color: "RED",
    marked_range: range(toFrames(m.at, view), 0, rate),
    comment: "",
    metadata: {},
  }));
  const timeline = {
    OTIO_SCHEMA: "Timeline.1",
    name: view.name,
    global_start_time: rt(0, rate),
    metadata: { framewright: { width: view.width, height: view.height, sampleRate: view.sampleRate } },
    tracks: {
      OTIO_SCHEMA: "Stack.1",
      name: "tracks",
      source_range: null,
      effects: [],
      markers,
      enabled: true,
      children: [...video.map((t) => otioTrack(view, t, rate)), ...linkedSound(view).map((t) => otioTrack(view, t, rate)), ...audio.map((t) => otioTrack(view, t, rate))],
      metadata: {},
    },
  };
  return JSON.stringify(timeline, null, 2) + "\n";
}

/** "HH:MM:SS:FF" non-drop-frame timecode, frames counted at the rounded rate. */
export function edlTimecode(frames: number, rate: number): string {
  const fps = Math.max(1, Math.round(rate));
  const f = Math.max(0, Math.round(frames));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(f / (fps * 3600)))}:${p(Math.floor(f / (fps * 60)) % 60)}:${p(Math.floor(f / fps) % 60)}:${p(f % fps)}`;
}

/** Up to 8 characters, letters and digits only, as old EDL readers expect for reel names. */
export function reelName(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return (base || "AX").slice(0, 8);
}

/** Video tracks that have clips, top first, for choosing which one goes in the EDL. */
export function edlTracks(view: ProjectView): TrackView[] {
  return view.tracks.filter((t) => t.kind === "video" && t.clips.some((c) => !c.title && !c.adjustment));
}

/**
 * One video track as a CMX 3600 EDL. Record times start at 01:00:00:00, the
 * usual start of a programme; each event names its source file in a
 * "FROM CLIP NAME" comment so the other editor can relink it.
 */
export function toEdl(view: ProjectView, trackId: string): string {
  const rate = frameRate(view);
  const fps = Math.round(rate);
  const hour = fps * 3600;
  const track = view.tracks.find((t) => t.id === trackId);
  const lines = [`TITLE: ${view.name.toUpperCase().slice(0, 70)}`, "FCM: NON-DROP FRAME", ""];
  if (!track) return lines.join("\n");
  let n = 0;
  const clips = [...track.clips].filter((c) => !c.title && !c.adjustment).sort((a, b) => a.start - b.start);
  for (const clip of clips) {
    const media = view.media.find((m) => m.id === clip.media);
    const dur = toFrames(clip.duration, view);
    if (dur <= 0) continue;
    n += 1;
    const recIn = hour + toFrames(clip.start, view);
    const src = sourceFrames(clip, media, view);
    const name = media?.name ?? "Missing media";
    const reel = reelName(name);
    const num = String(n).padStart(3, "0");
    const srcOut = src.start + (clip.freeze ? 1 : src.length);
    lines.push(`${num}  ${reel.padEnd(8)} V     C        ${edlTimecode(src.start, rate)} ${edlTimecode(srcOut, rate)} ${edlTimecode(recIn, rate)} ${edlTimecode(recIn + dur, rate)}`);
    const speed = (clip.speed ?? 1000) / 1000;
    if (clip.freeze || speed !== 1 || clip.reversed) {
      const fpsOut = clip.freeze ? 0 : (clip.reversed ? -1 : 1) * speed * rate;
      lines.push(`M2   ${reel.padEnd(8)}       ${fpsOut.toFixed(1).padStart(5)}                ${edlTimecode(src.start, rate)}`);
    }
    lines.push(`* FROM CLIP NAME: ${name}`);
    if (clip.dissolve > 0) lines.push(`* DISSOLVE IN: ${toFrames(clip.dissolve, view)} FRAMES`);
    lines.push("");
  }
  return lines.join("\n");
}
