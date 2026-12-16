import { FLICKS_PER_SECOND, type DissolveKind, type MediaView, type ProjectView, type TransformKey } from "@framewright/engine-wasm";
import { create } from "zustand";
import { slowZoomKeys } from "./ken-burns";
import { useProject } from "./project";
import { usedMedia } from "./bins";

/**
 * A photo slideshow in one step: the chosen photos back to back at the end
 * of the first video track, each drifting slowly in or out, a transition
 * between them, and music underneath that fades out with the last photo.
 * "Fit to the music" spreads the photos over the whole song instead.
 */

export interface SlideshowOptions {
  /** Media ids of the photos, in order. */
  photos: readonly string[];
  /** Seconds each photo stays on screen (ignored when fitting to music). */
  seconds: number;
  slowZoom: boolean;
  /** "none" for straight cuts. */
  transition: DissolveKind | "none";
  /** Media id of the music, or "" for none. */
  music: string;
  /** Spread the photos over the whole song. */
  fitToMusic: boolean;
}

export const SLIDE_SECONDS = { min: 1, max: 10, start: 3 } as const;
/** Seconds of each transition (shorter on very short photos). */
export const SLIDE_TRANSITION = 0.6;
/** Seconds the music fades out over at the end. */
export const MUSIC_FADE = 2;

export const useSlideshow = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

/** The project's photos, the ones not on the timeline yet first, then by name. */
export function slideshowPhotos(view: ProjectView): MediaView[] {
  const used = usedMedia(view);
  return view.media
    .filter((m) => m.still)
    .sort((a, b) => Number(used.has(a.id)) - Number(used.has(b.id)) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Sound-only media that can play under a slideshow. */
export function slideshowMusic(view: ProjectView): MediaView[] {
  return view.media.filter((m) => m.hasAudio && !m.hasVideo && !m.still);
}

/** Seconds per photo: as asked, or the song's length shared out, within the limits. */
export function secondsPerPhoto(count: number, seconds: number, musicSecs: number | null): number {
  const raw = musicSecs !== null && count > 0 ? musicSecs / count : seconds;
  return Math.min(SLIDE_SECONDS.max, Math.max(SLIDE_SECONDS.min, raw));
}

export interface SlideshowPlan {
  track: string | null;
  start: number;
  slides: { media: string; duration: number; keys: TransformKey[]; transition?: { length: number; kind: DissolveKind } }[];
  music?: { track: string | null; media: string; duration: number; fadeOut: number };
  total: number;
}

function endOfTrack(view: ProjectView, id: string): number {
  return view.tracks.find((t) => t.id === id)?.clips.reduce((e, c) => Math.max(e, c.start + c.duration), 0) ?? 0;
}

/** What `makeSlideshow` will place. A null track means one has to be added first. */
export function planSlideshow(view: ProjectView, o: SlideshowOptions): SlideshowPlan | null {
  const photos = o.photos.filter((id) => view.media.some((m) => m.id === id && m.still));
  if (photos.length === 0) return null;
  const song = o.music ? view.media.find((m) => m.id === o.music) : undefined;
  const songSecs = song ? song.duration / FLICKS_PER_SECOND : null;
  const each = Math.round(secondsPerPhoto(photos.length, o.seconds, o.fitToMusic ? songSecs : null) * FLICKS_PER_SECOND);
  const video = view.tracks.find((t) => t.kind === "video" && !t.locked) ?? null;
  const start = video ? endOfTrack(view, video.id) : 0;
  const length = Math.min(Math.round(SLIDE_TRANSITION * FLICKS_PER_SECOND), Math.floor(each / 2));
  const slides = photos.map((media, i) => ({
    media,
    duration: each,
    keys: o.slowZoom ? slowZoomKeys({ sourceIn: 0, duration: each, speed: 1000 }, i) : [],
    ...(o.transition !== "none" && i > 0 ? { transition: { length, kind: o.transition } } : {}),
  }));
  const total = each * photos.length;
  let music: SlideshowPlan["music"];
  if (song) {
    const duration = Math.min(total, song.duration);
    const free = view.tracks.find((t) => t.kind === "audio" && !t.locked && t.clips.every((c) => c.start + c.duration <= start || c.start >= start + duration));
    music = { track: free?.id ?? null, media: song.id, duration, fadeOut: Math.min(Math.round(MUSIC_FADE * FLICKS_PER_SECOND), Math.floor(duration / 4)) };
  }
  return { track: video?.id ?? null, start, slides, ...(music ? { music } : {}), total };
}

/** Make the slideshow; returns how many photos went in. */
export function makeSlideshow(o: SlideshowOptions): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const plan = planSlideshow(session.view(), o);
  if (!plan) {
    useProject.setState({ notice: "Pick at least one photo for the slideshow" });
    return 0;
  }
  try {
    const track = plan.track ?? session.addNextTrack("video");
    const music = plan.music ? { ...plan.music, track: plan.music.track ?? session.addNextTrack("audio") } : undefined;
    session.makeSlideshow(track, plan.start, plan.slides, music);
    const secs = Math.round(plan.total / FLICKS_PER_SECOND);
    useProject.setState({ notice: `Made a ${secs} s slideshow of ${plan.slides.length} photo${plan.slides.length === 1 ? "" : "s"}${music ? " with music" : ""}` });
    return plan.slides.length;
  } catch (e) {
    useProject.setState({ notice: `Could not make the slideshow: ${e instanceof Error ? e.message : String(e)}` });
    return 0;
  }
}
