import { FLICKS_PER_SECOND, type ImportClip, type ImportTimeline, type MediaView, type ProjectView, type TrackKind } from "@framewright/engine-wasm";

/**
 * Read another editor's timeline (8.15 round-trips): OpenTimelineIO (.otio),
 * Final Cut Pro 7 XML (.xml, from Premiere Pro, Resolve or Avid) or a CMX 3600
 * EDL (.edl). Clips are matched to media already in the project by file
 * name; the cut list comes in as new tracks, in one undo step.
 */

/** A clip as the file describes it; times in seconds, source times in the media played forwards. */
export interface ParsedClip {
  /** The media file's name, as the file gives it (no folders). */
  file: string;
  start: number;
  duration: number;
  /** Where the clip starts in the media, played forwards (for a reversed clip, the earliest moment it uses). */
  in: number;
  /** 1 = normal; always positive. */
  speed: number;
  reversed: boolean;
  /** Dissolve from the clip before, starting at this clip's start. */
  dissolve: number;
}

export interface ParsedTrack {
  kind: TrackKind;
  name: string;
  clips: ParsedClip[];
}

export interface ParsedTimeline {
  name: string;
  /** Bottom video track first, as in a Framewright view. */
  tracks: ParsedTrack[];
  markers: { at: number; name: string }[];
}

export function isTimelineFile(f: { name: string }): boolean {
  return /\.(otio|xml|edl)$/i.test(f.name);
}

/** The last part of a path or file URL, decoded. */
export function baseName(pathOrUrl: string): string {
  let s = pathOrUrl.trim();
  try {
    s = decodeURIComponent(s);
  } catch {
    // Keep it as written.
  }
  return s.split(/[\\/]/).pop() ?? s;
}

// ---------------------------------------------------------------- OTIO

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const schema = (v: unknown): string => String(obj(v).OTIO_SCHEMA ?? "");
function secs(rt: unknown): number {
  const o = obj(rt);
  const value = Number(o.value);
  const rate = Number(o.rate);
  return Number.isFinite(value) && rate > 0 ? value / rate : 0;
}

function otioFile(clip: Json): string {
  const refs = obj(clip.media_references);
  const ref = obj(refs[String(clip.active_media_reference_key ?? "DEFAULT_MEDIA")] ?? clip.media_reference);
  if (typeof ref.target_url === "string" && ref.target_url) return baseName(ref.target_url);
  return String(clip.name ?? "");
}

export function parseOtio(text: string): ParsedTimeline {
  const root = obj(JSON.parse(text));
  if (!schema(root).startsWith("Timeline.")) throw new Error("not an OpenTimelineIO timeline");
  const stack = obj(root.tracks);
  const markers: ParsedTimeline["markers"] = [];
  for (const m of [...((stack.markers as unknown[]) ?? []), ...((root.markers as unknown[]) ?? [])]) {
    const mo = obj(m);
    markers.push({ at: secs(obj(mo.marked_range).start_time), name: String(mo.name ?? "Marker") });
  }
  const tracks: ParsedTrack[] = [];
  for (const t of (stack.children as unknown[]) ?? []) {
    const to = obj(t);
    if (!schema(to).startsWith("Track.")) continue;
    const kind: TrackKind = String(to.kind).toLowerCase() === "audio" ? "audio" : "video";
    const clips: ParsedClip[] = [];
    let at = 0;
    let dissolve = 0;
    for (const item of (to.children as unknown[]) ?? []) {
      const io = obj(item);
      const s = schema(io);
      if (s.startsWith("Transition.")) {
        dissolve = secs(io.in_offset) + secs(io.out_offset);
        continue;
      }
      const range = obj(io.source_range);
      const dur = secs(range.duration);
      if (s.startsWith("Clip.")) {
        let speed = 1;
        let reversed = false;
        for (const e of (io.effects as unknown[]) ?? []) {
          const eo = obj(e);
          if (schema(eo).startsWith("LinearTimeWarp.")) {
            const k = Number(eo.time_scalar);
            if (Number.isFinite(k) && k !== 0) {
              speed = Math.abs(k);
              reversed = k < 0;
            }
          }
        }
        clips.push({ file: otioFile(io), start: at, duration: dur, in: secs(range.start_time), speed, reversed, dissolve });
      }
      dissolve = 0;
      at += dur;
    }
    tracks.push({ kind, name: String(to.name ?? ""), clips });
  }
  return { name: String(root.name ?? ""), tracks, markers };
}

// ---------------------------------------------------------------- FCP 7 XML

const child = (el: Element | null | undefined, tag: string): Element | null => (el ? (Array.from(el.children).find((c) => c.tagName === tag) ?? null) : null);
const childNum = (el: Element | null, tag: string): number => {
  const v = Number(child(el, tag)?.textContent?.trim());
  return Number.isFinite(v) ? v : NaN;
};

/** Frames per second from an FCP `<rate>`. */
export function fcpRate(rate: Element | null): number {
  const tb = childNum(rate, "timebase");
  if (!(tb > 0)) return 0;
  const ntsc = child(rate, "ntsc")?.textContent?.trim().toUpperCase() === "TRUE";
  return ntsc ? (tb * 1000) / 1001 : tb;
}

function cutPoint(tr: Element): number {
  const s = childNum(tr, "start");
  const e = childNum(tr, "end");
  const align = child(tr, "alignment")?.textContent?.trim() ?? "center";
  if (align.startsWith("start")) return s;
  if (align.startsWith("end")) return e;
  return Math.round((s + e) / 2);
}

function fcpSpeed(clip: Element): { speed: number; reversed: boolean } {
  for (const effect of Array.from(clip.querySelectorAll(":scope > filter > effect"))) {
    if (child(effect, "effectid")?.textContent?.trim() !== "timeremap") continue;
    let speed = 1;
    let reversed = false;
    for (const p of Array.from(effect.querySelectorAll(":scope > parameter"))) {
      const id = child(p, "parameterid")?.textContent?.trim();
      const value = child(p, "value")?.textContent?.trim() ?? "";
      if (id === "speed" && Number(value)) {
        speed = Math.abs(Number(value)) / 100;
        if (Number(value) < 0) reversed = true;
      }
      if (id === "reverse" && value.toUpperCase() === "TRUE") reversed = true;
    }
    return { speed, reversed };
  }
  return { speed: 1, reversed: false };
}

export function parseFcpXml(text: string): ParsedTimeline {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror") || doc.documentElement.tagName !== "xmeml") throw new Error("not a Final Cut Pro 7 XML file (xmeml)");
  const seq = doc.querySelector("sequence");
  if (!seq) throw new Error("the XML file has no sequence");
  const fps = fcpRate(child(seq, "rate")) || 30;
  // Files are described in full once, then referred to by id.
  const files = new Map<string, string>();
  for (const f of Array.from(doc.querySelectorAll("file"))) {
    const url = child(f, "pathurl")?.textContent ?? "";
    const name = url ? baseName(url) : (child(f, "name")?.textContent?.trim() ?? "");
    const id = f.getAttribute("id");
    if (id && name && !files.has(id)) files.set(id, name);
  }
  const media = child(seq, "media");
  const tracks: ParsedTrack[] = [];
  for (const kind of ["video", "audio"] as const) {
    let n = 0;
    for (const track of Array.from(child(media, kind)?.children ?? []).filter((e) => e.tagName === "track")) {
      n += 1;
      const clips: ParsedClip[] = [];
      let lastTransition: Element | null = null;
      let prevEnd = -1;
      for (const item of Array.from(track.children)) {
        if (item.tagName === "transitionitem") {
          lastTransition = item;
          continue;
        }
        if (item.tagName !== "clipitem") {
          if (item.tagName === "generatoritem") lastTransition = null;
          continue;
        }
        const file = child(item, "file");
        const name = file ? (files.get(file.getAttribute("id") ?? "") ?? baseName(child(file, "pathurl")?.textContent ?? child(file, "name")?.textContent ?? "")) : "";
        const inF = childNum(item, "in");
        const outF = childNum(item, "out");
        let start = childNum(item, "start");
        let end = childNum(item, "end");
        let dissolve = 0;
        // Next to a transition FCP writes -1; the transition says where the cut is.
        if (start < 0 && lastTransition) start = cutPoint(lastTransition);
        else if (start < 0) start = Math.max(0, prevEnd);
        if (lastTransition && Math.abs(cutPoint(lastTransition) - start) <= 1) {
          dissolve = childNum(lastTransition, "end") - childNum(lastTransition, "start");
        }
        if (end < 0) end = start + (outF - inF);
        lastTransition = null;
        prevEnd = end;
        if (!name || !(end > start) || !Number.isFinite(inF)) continue;
        const { speed, reversed } = fcpSpeed(item);
        clips.push({ file: name, start: start / fps, duration: (end - start) / fps, in: (inF * speed) / fps, speed, reversed, dissolve: Math.max(0, dissolve) / fps });
      }
      tracks.push({ kind, name: `${kind === "video" ? "V" : "A"}${n}`, clips });
    }
  }
  const markers = Array.from(seq.children)
    .filter((e) => e.tagName === "marker")
    .map((m) => ({ at: childNum(m, "in") / fps, name: child(m, "name")?.textContent?.trim() || "Marker" }))
    .filter((m) => Number.isFinite(m.at) && m.at >= 0);
  return { name: child(seq, "name")?.textContent?.trim() ?? "", tracks, markers };
}

// ---------------------------------------------------------------- CMX 3600 EDL

/** "HH:MM:SS:FF" (or ";" for drop frame) to frames, counted at the rounded rate. */
export function tcFrames(tc: string, fps: number): number {
  const [h, m, s, f] = tc.split(/[:;.]/).map(Number);
  const r = Math.max(1, Math.round(fps));
  return ((h! * 60 + m!) * 60 + s!) * r + f!;
}

const EVENT = /^(\d{1,6})\s+(\S+)\s+(\S+)\s+(C|D|W\d+|K\S*)\s+(?:(\d+)\s+)?(\d\d[:;.]\d\d[:;.]\d\d[:;.]\d\d)\s+(\d\d[:;.]\d\d[:;.]\d\d[:;.]\d\d)\s+(\d\d[:;.]\d\d[:;.]\d\d[:;.]\d\d)\s+(\d\d[:;.]\d\d[:;.]\d\d[:;.]\d\d)/;

export function parseEdl(text: string, fps: number): ParsedTimeline {
  type Ev = { reel: string; track: string; recIn: number; recOut: number; srcIn: number; dissolve: number; file: string; speed: number; reversed: boolean };
  const events: Ev[] = [];
  let title = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^TITLE:/i.test(line)) title = line.slice(6).trim();
    const e = EVENT.exec(line);
    if (e) {
      events.push({
        reel: e[2]!,
        track: e[3]!.toUpperCase(),
        recIn: tcFrames(e[8]!, fps),
        recOut: tcFrames(e[9]!, fps),
        srcIn: tcFrames(e[6]!, fps),
        dissolve: e[4] === "D" ? Number(e[5] ?? 0) : 0,
        file: "",
        speed: 1,
        reversed: false,
      });
      continue;
    }
    const last = events.at(-1);
    if (!last) continue;
    const from = /^\*\s*FROM CLIP NAME:\s*(.+)$/i.exec(line);
    if (from) last.file = baseName(from[1]!);
    const diss = /^\*\s*DISSOLVE IN:\s*(\d+)/i.exec(line);
    if (diss) last.dissolve = Number(diss[1]);
    const m2 = /^M2\s+\S+\s+(-?\d+(?:\.\d+)?)\s/.exec(line);
    if (m2) {
      const v = Number(m2[1]);
      if (v !== 0) {
        last.speed = Math.abs(v) / fps;
        last.reversed = v < 0;
      }
    }
  }
  const usable = events.filter((e) => e.recOut > e.recIn);
  // Programmes usually start at 01:00:00:00; count from the whole hour before the first event.
  const hour = Math.max(1, Math.round(fps)) * 3600;
  const offset = usable.length ? Math.floor(Math.min(...usable.map((e) => e.recIn)) / hour) * hour : 0;
  const byTrack = new Map<string, ParsedTrack>();
  for (const e of usable) {
    const kind: TrackKind = e.track.startsWith("V") || e.track === "B" || e.track.includes("/V") ? "video" : "audio";
    const name = kind === "video" ? "V1" : e.track.replace(/^A$/, "A1");
    const key = `${kind}:${name}`;
    if (!byTrack.has(key)) byTrack.set(key, { kind, name, clips: [] });
    byTrack.get(key)!.clips.push({
      file: e.file || e.reel,
      start: (e.recIn - offset) / fps,
      duration: (e.recOut - e.recIn) / fps,
      in: e.srcIn / fps,
      speed: e.speed,
      reversed: e.reversed,
      dissolve: e.dissolve / fps,
    });
  }
  const tracks = [...byTrack.values()].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "video" ? -1 : 1));
  for (const t of tracks) t.clips.sort((a, b) => a.start - b.start);
  return { name: title, tracks, markers: [] };
}

export function parseTimeline(name: string, text: string, fps: number): ParsedTimeline {
  if (/\.otio$/i.test(name)) return parseOtio(text);
  if (/\.edl$/i.test(name)) return parseEdl(text, fps);
  if (/\.xml$/i.test(name)) return parseFcpXml(text);
  throw new Error("timelines can be .otio, .xml (Final Cut Pro 7) or .edl");
}

// ---------------------------------------------------------------- Matching

const stem = (n: string) => n.toLowerCase().replace(/\.[^.]+$/, "");
const reelOf = (n: string) => (stem(n).replace(/[^a-z0-9]/g, "").toUpperCase() || "AX").slice(0, 8);

/** The project's media for a file name: same name, else same name without extension, else same EDL reel name. */
export function matchMedia(file: string, media: readonly MediaView[]): MediaView | null {
  const want = file.toLowerCase();
  return (
    media.find((m) => m.name.toLowerCase() === want) ??
    media.find((m) => stem(m.name) === stem(file)) ??
    (file.length <= 8 ? (media.find((m) => reelOf(m.name) === file.toUpperCase()) ?? null) : null)
  );
}

const SPEED_MIN = 100;
const SPEED_MAX = 10_000;
const S = FLICKS_PER_SECOND;

export interface ImportPlan {
  timeline: ImportTimeline;
  clips: number;
  /** File names the project has no media for (their clips are left out). */
  missing: string[];
}

/**
 * Turn a parsed timeline into new tracks for this project: match media,
 * leave out sound copies of video clips (Framewright's video clips carry
 * their own sound), fit clips inside their media and the frame grid, and
 * keep clips on a track from overlapping.
 */
export function planImport(parsed: ParsedTimeline, view: ProjectView): ImportPlan {
  const missing = new Set<string>();
  const videoSpans = new Set<string>();
  const key = (id: string, c: ParsedClip) => `${id}@${Math.round(c.start * 100)}/${Math.round(c.in * 100)}/${Math.round(c.duration * 100)}`;
  for (const t of parsed.tracks) {
    if (t.kind !== "video") continue;
    for (const c of t.clips) {
      const m = matchMedia(c.file, view.media);
      if (m?.hasAudio) videoSpans.add(key(m.id, c));
    }
  }
  const fps = view.fpsNum / view.fpsDen;
  const frame = (sec: number) => Math.round(Math.round(sec * fps) * (S / fps));
  const tracks: ImportTimeline["tracks"] = [];
  const seenAudio = new Set<string>();
  let count = 0;
  for (const t of parsed.tracks) {
    const clips: ImportClip[] = [];
    let end = 0;
    for (const c of t.clips) {
      const m = matchMedia(c.file, view.media);
      if (!m) {
        if (c.file) missing.add(c.file);
        continue;
      }
      if (t.kind === "video" ? !m.hasVideo : !m.hasAudio) continue;
      if (t.kind === "audio") {
        const k = key(m.id, c);
        // The video clip already plays this sound, or another track (the right channel) has it.
        if (videoSpans.has(k) || seenAudio.has(k)) continue;
        seenAudio.add(k);
      }
      let start = frame(c.start);
      let duration = frame(c.start + c.duration) - start;
      const speed = m.still ? 1 : Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(c.speed * 1000))) / 1000;
      let inF = Math.max(0, Math.round(c.in * S));
      if (start < end) {
        const cut = end - start;
        start = end;
        duration -= cut;
        inF += Math.round(cut * speed);
      }
      if (!m.still) {
        // Fit inside the media (frame rounding in the file can reach a frame past its end).
        const room = m.duration - inF;
        if (room <= 0) continue;
        duration = Math.min(duration, Math.floor(room / speed));
      }
      if (duration <= 0) continue;
      const span = Math.floor(duration * speed);
      const sourceIn = m.still ? 0 : c.reversed ? Math.max(0, m.duration - inF - span) : inF;
      const touching = clips.length > 0 && start === end;
      const dissolve = touching ? Math.min(duration, frame(c.dissolve)) : 0;
      const clip: ImportClip = { media: m.id, start, sourceIn, duration };
      if (!m.still && speed !== 1) clip.speed = Math.round(speed * 1000);
      if (!m.still && c.reversed) clip.reversed = true;
      if (dissolve > 0) clip.dissolve = dissolve;
      clips.push(clip);
      end = start + duration;
    }
    if (clips.length === 0) continue;
    count += clips.length;
    tracks.push({ kind: t.kind, name: `${t.name || (t.kind === "video" ? "V" : "A")} (imported)`, clips });
  }
  const markers = parsed.markers.filter((m) => m.at >= 0).map((m) => ({ at: frame(m.at), name: m.name.slice(0, 200) }));
  return { timeline: { tracks, markers }, clips: count, missing: [...missing].sort() };
}
