import type { ClipView, MediaView, ProjectView, TrackView } from "@framewright/engine-wasm";
import { frameRate, linkedSound, sourceFrames, toFrames } from "./interchange";

/**
 * The timeline as Final Cut Pro 7 XML (xmeml version 5), which Premiere Pro,
 * DaVinci Resolve, Avid and Final Cut Pro X (through its converters) import.
 * Cuts, gaps, cross dissolves, speed changes, reverse, track enable and
 * markers come across; each clip names its media file so the other app
 * relinks it. Titles, adjustment layers, grades and effects stay in
 * Framewright. With a speed change, in and out count frames of the retimed
 * clip (source frames divided by the speed), as Premiere writes them, so
 * out - in always equals end - start.
 */

/** Escape text for an XML element or attribute. */
export function xmlText(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
}

/** `<rate>` for the project: whole-number timebase, NTSC flag for the x/1.001 rates. */
export function xmlRate(view: Pick<ProjectView, "fpsNum" | "fpsDen">): string {
  const ntsc = view.fpsDen === 1001;
  const timebase = Math.round(frameRate(view) * (ntsc ? 1.001 : 1));
  return `<rate><timebase>${timebase}</timebase><ntsc>${ntsc ? "TRUE" : "FALSE"}</ntsc></rate>`;
}

/** A path URL Premiere and Resolve accept; only the file's name is known, so they ask to relink it. */
export function pathUrl(name: string): string {
  return `file://localhost/${encodeURIComponent(name)}`;
}

function speedFilter(speed: number, reversed: boolean): string {
  const pct = Math.round(speed * 100 * 1000) / 1000;
  return [
    "<filter><effect>",
    "<name>Time Remap</name><effectid>timeremap</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype>",
    "<parameter><parameterid>variablespeed</parameterid><name>variablespeed</name><valuemin>0</valuemin><valuemax>1</valuemax><value>0</value></parameter>",
    `<parameter><parameterid>speed</parameterid><name>speed</name><valuemin>-100000</valuemin><valuemax>100000</valuemax><value>${pct}</value></parameter>`,
    `<parameter><parameterid>reverse</parameterid><name>reverse</name><value>${reversed ? "TRUE" : "FALSE"}</value></parameter>`,
    "<parameter><parameterid>frameblending</parameterid><name>frameblending</name><value>FALSE</value></parameter>",
    "</effect></filter>",
  ].join("");
}

const DISSOLVE_EFFECT = {
  video: "<effect><name>Cross Dissolve</name><effectid>Cross Dissolve</effectid><effectcategory>Dissolve</effectcategory><effecttype>transition</effecttype><mediatype>video</mediatype></effect>",
  audio: "<effect><name>Cross Fade (+3dB)</name><effectid>KGAudioTransCrossFade3dB</effectid><effecttype>transition</effecttype><mediatype>audio</mediatype></effect>",
};

interface Ctx {
  view: ProjectView;
  rate: string;
  /** Media ids whose <file> has been written in full; later clips refer to it by id. */
  files: Set<string>;
  next: number;
}

function fileXml(ctx: Ctx, media: MediaView): string {
  const id = `file-${media.id}`;
  if (ctx.files.has(media.id)) return `<file id="${xmlText(id)}"/>`;
  ctx.files.add(media.id);
  const kinds = [media.hasVideo ? "<video/>" : "", media.hasAudio ? "<audio><channelcount>2</channelcount></audio>" : ""].join("");
  return `<file id="${xmlText(id)}"><name>${xmlText(media.name)}</name><pathurl>${xmlText(pathUrl(media.name))}</pathurl>${ctx.rate}<duration>${toFrames(media.duration, ctx.view)}</duration><media>${kinds}</media></file>`;
}

/** Clips the other app can relink: media clips only. */
function exportable(view: ProjectView, c: ClipView): MediaView | null {
  if (c.title || c.adjustment) return null;
  return view.media.find((m) => m.id === c.media) ?? null;
}

function trackXml(ctx: Ctx, track: TrackView, kind: "video" | "audio"): string {
  const { view } = ctx;
  const out: string[] = [];
  let at = 0;
  const clips = [...track.clips].sort((a, b) => a.start - b.start);
  for (const clip of clips) {
    const media = exportable(view, clip);
    if (!media) continue;
    const start = Math.max(at, toFrames(clip.start, view));
    const end = toFrames(clip.start + clip.duration, view);
    if (end <= start) continue;
    const head = start - toFrames(clip.start, view);
    const dissolve = Math.min(end - start, toFrames(clip.dissolve, view));
    if (dissolve > 0 && start === at && at > 0) {
      out.push(`<transitionitem>${ctx.rate}<start>${start}</start><end>${start + dissolve}</end><alignment>start</alignment>${DISSOLVE_EFFECT[kind]}</transitionitem>`);
    }
    const speed = clip.freeze ? 1 : (clip.speed ?? 1000) / 1000;
    const src = sourceFrames(clip, media, view);
    const inF = Math.round(src.start / speed) + head;
    const id = `clipitem-${ctx.next++}`;
    const retimed = !clip.freeze && (speed !== 1 || !!clip.reversed);
    out.push(
      [
        `<clipitem id="${id}">`,
        `<name>${xmlText(media.name)}</name><enabled>TRUE</enabled>`,
        `<duration>${Math.round(toFrames(media.duration, view) / speed)}</duration>${ctx.rate}`,
        `<start>${start}</start><end>${end}</end><in>${inF}</in><out>${inF + (end - start)}</out>`,
        fileXml(ctx, media),
        kind === "audio" ? "<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>" : "",
        retimed ? speedFilter(speed, !!clip.reversed) : "",
        clip.freeze ? "<comments><mastercomment1>Freeze frame in Framewright</mastercomment1></comments>" : "",
        "</clipitem>",
      ].join(""),
    );
    at = end;
  }
  const on = kind === "video" ? !track.hidden : !track.muted;
  return `<track><enabled>${on ? "TRUE" : "FALSE"}</enabled><locked>${track.locked ? "TRUE" : "FALSE"}</locked>${out.join("")}</track>`;
}

/** The whole timeline as FCP 7 XML. */
export function toFcpXml(view: ProjectView): string {
  const ctx: Ctx = { view, rate: xmlRate(view), files: new Set(), next: 1 };
  // FCP lists video tracks bottom first (V1 first); Framewright's are top first.
  const video = view.tracks.filter((t) => t.kind === "video").reverse();
  const audio = [...linkedSound(view), ...view.tracks.filter((t) => t.kind === "audio")];
  let end = 0;
  for (const t of view.tracks) for (const c of t.clips) end = Math.max(end, toFrames(c.start + c.duration, view));
  const markers = (view.markers ?? [])
    .map((m) => `<marker><name>${xmlText(m.name)}</name><comment></comment><in>${toFrames(m.at, view)}</in><out>-1</out></marker>`)
    .join("");
  const format = `<format><samplecharacteristics>${ctx.rate}<width>${view.width}</width><height>${view.height}</height><pixelaspectratio>square</pixelaspectratio><anamorphic>FALSE</anamorphic><fielddominance>none</fielddominance></samplecharacteristics></format>`;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<!DOCTYPE xmeml>",
    '<xmeml version="5">',
    `<sequence id="sequence-1"><name>${xmlText(view.name)}</name><duration>${end}</duration>${ctx.rate}`,
    `<timecode>${ctx.rate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>`,
    "<media>",
    `<video>${format}${video.map((t) => trackXml(ctx, t, "video")).join("")}</video>`,
    `<audio><numOutputChannels>2</numOutputChannels><format><samplecharacteristics><depth>16</depth><samplerate>${view.sampleRate}</samplerate></samplecharacteristics></format>${audio.map((t) => trackXml(ctx, t, "audio")).join("")}</audio>`,
    "</media>",
    markers,
    "</sequence>",
    "</xmeml>",
    "",
  ];
  return lines.join("\n");
}
