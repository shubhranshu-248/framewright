/** Time on the project timeline, in flicks (705,600,000 per second). */
export type Flicks = number;

export const FLICKS_PER_SECOND = 705_600_000;

export function secondsToFlicks(seconds: number): Flicks {
  return Math.round(seconds * FLICKS_PER_SECOND);
}

export function flicksToSeconds(f: Flicks): number {
  return f / FLICKS_PER_SECOND;
}

export type TrackKind = "video" | "audio";
export type TrimEdge = "head" | "tail";
export type BlendMode = "normal" | "screen" | "multiply" | "add";
export const BLEND_MODES: readonly BlendMode[] = ["normal", "screen", "multiply", "add"];
/** Full opacity in thousandths. */
export const OPACITY_FULL = 1000;

export interface MediaView {
  id: string;
  name: string;
  fingerprint: string;
  duration: Flicks;
  hasVideo: boolean;
  hasAudio: boolean;
}

/** A text title: centre position in thousandths of the frame, size in pixels of a 1080-line frame. */
export interface TitleStyle {
  text: string;
  size: number;
  /** "#rrggbb" */
  color: string;
  x: number;
  y: number;
  backdrop: boolean;
}

export interface ClipView {
  id: string;
  media: string;
  start: Flicks;
  sourceIn: Flicks;
  duration: Flicks;
  /** 0..1000 thousandths. */
  opacity: number;
  blend: BlendMode;
  /** Gain in millibels (hundredths of a dB), -6000..1200; 0 = unchanged. */
  volumeMb: number;
  fadeIn: Flicks;
  fadeOut: Flicks;
  /** Cross-dissolve from the clip before it on the track, from this clip's start; 0 = straight cut. */
  dissolve: Flicks;
  /** Set on title clips, which have no media (media is ""). */
  title?: TitleStyle | null;
}

export interface TrackView {
  id: string;
  kind: TrackKind;
  name: string;
  clips: ClipView[];
}

export interface ProjectView {
  name: string;
  fpsNum: number;
  fpsDen: number;
  width: number;
  height: number;
  sampleRate: number;
  media: MediaView[];
  tracks: TrackView[];
}

export interface ProjectSettings {
  name: string;
  fpsNum: number;
  fpsDen: number;
  width: number;
  height: number;
  sampleRate: number;
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  name: "Untitled project",
  fpsNum: 30,
  fpsDen: 1,
  width: 1920,
  height: 1080,
  sampleRate: 48_000,
};

/** The methods of the wasm `Project` class that the session uses. */
export interface ProjectCore {
  addMedia(name: string, fingerprint: string, duration: number, hasVideo: boolean, hasAudio: boolean): string;
  addTrack(kind: string, name: string): string;
  insertClip(track: string, media: string, start: number, sourceIn: number, duration: number): string;
  moveClip(clip: string, track: string, start: number): void;
  trimClip(clip: string, edge: string, delta: number): void;
  deleteClip(clip: string): void;
  rippleDelete(clip: string): void;
  splitClip(clip: string, at: number): string;
  setClipVolume(clip: string, millibels: number): void;
  setClipFades(clip: string, fadeIn: number, fadeOut: number): void;
  setClipDissolve(clip: string, length: number): void;
  insertTitle(track: string, start: number, duration: number, text: string): string;
  setTitle(clip: string, styleJson: string): void;
  setClipOpacity(clip: string, opacity: number): void;
  setClipBlend(clip: string, blend: string): void;
  undo(): string | undefined;
  redo(): string | undefined;
  history(): string[];
  toBytes(): Uint8Array;
  viewJson(): string;
  free(): void;
}

/** The wasm module's `Project` constructor and loader. */
export interface ProjectFactory {
  create(s: ProjectSettings): ProjectCore;
  open(bytes: Uint8Array): ProjectCore;
}
