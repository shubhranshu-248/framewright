/** Time on the project timeline, in flicks (705,600,000 per second). */
export type Flicks = number;

export const FLICKS_PER_SECOND = 705_600_000;

/** Longest favourite name, in characters (the engine cuts longer names). */
export const FAVOURITE_NAME_CHARS_MAX = 80;

/** Longest clip name, in characters (the engine cuts longer names). */
export const CLIP_NAME_CHARS_MAX = 80;

export function secondsToFlicks(seconds: number): Flicks {
  return Math.round(seconds * FLICKS_PER_SECOND);
}

export function flicksToSeconds(f: Flicks): number {
  return f / FLICKS_PER_SECOND;
}

export type TrackKind = "video" | "audio";
export type TrimEdge = "head" | "tail";
export type BlendMode = "normal" | "screen" | "multiply" | "add";

/** How slow motion fills in-between frames: repeat, mix two, or AI. */
export type SlowFrames = "repeat" | "blend" | "ai";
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
  /** A still picture whose clips hold one frame for any length. Older views may omit it. */
  still?: boolean;
  /** Star rating 0..5; omitted when 0. */
  rating?: number;
  /** Tags, as typed; omitted when none. */
  tags?: string[];
  /** Free note; omitted when empty. */
  note?: string;
}

/** A saved media pool search. */
/** A favourite part of a media file (flicks inside the file). */
export interface FavouriteView {
  id: string;
  media: string;
  from: number;
  to: number;
  name?: string;
}

export interface SmartBinView {
  id: string;
  name: string;
  query: string;
}

/** Audio visualisers a title can carry, drawn in its shape box. */
export type TitleVisual = "none" | "bars" | "mirror" | "wave" | "ring";

/** Kinds of moving particles a title can carry. */
export type TitleParticles = "none" | "snow" | "confetti" | "sparks" | "bubbles" | "dust" | "rain" | "leaks";

/** A shape drawn behind a title's text; the arrow points right (turn it with the clip's rotation). */
export type TitleShape = "none" | "rect" | "ellipse" | "line" | "arrow" | "progress" | "bars";
/** The line a title's text sits on. */
export type TitlePath = "none" | "arc" | "wave" | "circle";

/** A text title: centre position in thousandths of the frame, size in pixels of a 1080-line frame. */
export interface TitleStyle {
  text: string;
  size: number;
  /** "#rrggbb" */
  color: string;
  x: number;
  y: number;
  backdrop: boolean;
  /** Older projects may omit the look fields; read them with titleLook(). */
  font?: "sans" | "serif" | "mono";
  /** 300 to 900. */
  weight?: number;
  align?: "left" | "center" | "right";
  /** Outline width in pixels of a 1080-line frame, 0 to 40. */
  outline?: number;
  /** How it comes on and goes off; "none" when never set. */
  animation?: TitleAnimation;
  /** "#rrggbb" the fill fades to at the bottom, or "" for one colour. Older projects may omit it. */
  color2?: string;
  /** "#rrggbb" of the outline; black when omitted. */
  outlineColor?: string;
  /** Drop shadow strength under text without a backdrop, 0..100; 60 when omitted. */
  shadow?: number;
  /** Neon glow around the text in its own colour, 0..100; none when omitted. */
  glow?: number;
  /** A shape behind the text, centred on the title's position; "none" when left out. */
  shape?: TitleShape;
  /** Shape size in thousandths of the frame's width and height. */
  shapeW?: number;
  shapeH?: number;
  /** "#rrggbb" fill, or "" for none. */
  shapeFill?: string;
  /** Edge width in pixels of a 1080-line frame, 0..40 (a line's thickness). */
  shapeStroke?: number;
  shapeStrokeColor?: string;
  /** Rectangle corner rounding, 0..100. */
  radius?: number;
  /** Moving particles over the whole frame, behind the shape and text; "none" when left out. */
  particles?: TitleParticles;
  /** How many, 1..500. */
  particleCount?: number;
  /** "#rrggbb" for every particle, or "" for the kind's own colours. */
  particleColor?: string;
  /** An audio visualiser moving to the timeline's sound, in the shape box; "none" when left out. */
  visual?: TitleVisual;
  /** "#rrggbb" for the visualiser, or "" for the text colour. */
  visualColor?: string;
  /** Drawing only: the sound's level in each frequency band (0..1, low to high) at this moment. */
  spectrum?: readonly number[];
  /** Drawing only: how far through its clip a progress bar is (0..1), and its chapter marks as fractions of the bar. */
  progress?: number;
  progressTicks?: readonly number[];
  /** Drawing only: how far a highlighter has swept behind the text (0..1). */
  markerAt?: number;
  /** Drawing only: seconds into the clip, for moving particles. */
  particlesAt?: number;
  /** The line the text sits on; "none" (straight) when left out. */
  path?: TitlePath;
  /** How strongly the path bends, -100..100 (an arc: positive bulges up, negative sags). */
  bend?: number;
  /** When each word of `text` is said: [start, end] ms from the clip's start (auto captions). */
  words?: [number, number][];
  /** Set while drawing per-letter animation (never stored): seconds since the title started, and between letters. */
  lettersAt?: { t: number; stagger: number };
  /** Set while drawing word-by-word captions (never stored): words after this many are hidden. */
  wordsShown?: number;
  /** Set while drawing karaoke captions (never stored): the word lit up, counted from 0. */
  activeWord?: number;
}

/** One subtitle line on the timeline. */
/** What background removal keeps: people (portrait matting) or the main subject. */
export type Cutout = "people" | "subject" | "object";

export interface SubtitleCue {
  start: Flicks;
  duration: Flicks;
  text: string;
  /** [start, end] ms from the cue's start, one pair per word (auto captions). */
  words?: [number, number][];
}

export type TitleAnimation = "none" | "fade" | "rise" | "pop" | "type" | "words" | "karaoke" | "letters" | "roll" | "bounce" | "wiggle" | "slide" | "marker" | "scramble" | "spin" | "zoom" | "flicker" | "crawl";

/**
 * Primary colour correction, each value in thousandths (applied in linear
 * light before blending). NEUTRAL_GRADE changes nothing.
 */
export interface Grade {
  /** Stops, -4000..4000. */
  exposure: number;
  /** 0..2000, 1000 unchanged. */
  contrast: number;
  /** 0..2000, 1000 unchanged. */
  saturation: number;
  /** -1000 (cool) .. 1000 (warm). */
  temperature: number;
  /** -1000 (green) .. 1000 (magenta). */
  tint: number;
  /** -500..500. */
  lift: number;
  /** 200..5000, 1000 unchanged. */
  gamma: number;
  /** 0..4000, 1000 unchanged. */
  gain: number;
  /** Shifts every level, -500..500. */
  offset: number;
  /**
   * Colour wheels: each puck's position on its disc, -1000..1000 per axis.
   * Red sits at 0 degrees, green at 120, blue at 240; 0,0 changes nothing.
   */
  liftX: number;
  liftY: number;
  gammaX: number;
  gammaY: number;
  gainX: number;
  gainY: number;
  offsetX: number;
  offsetY: number;
}

export const NEUTRAL_GRADE: Readonly<Grade> = Object.freeze({
  exposure: 0,
  contrast: 1000,
  saturation: 1000,
  temperature: 0,
  tint: 0,
  lift: 0,
  gamma: 1000,
  gain: 1000,
  offset: 0,
  liftX: 0,
  liftY: 0,
  gammaX: 0,
  gammaY: 0,
  gainX: 0,
  gainY: 0,
  offsetX: 0,
  offsetY: 0,
});

/** Allowed range of each grade value. */
export const GRADE_RANGE: Readonly<Record<keyof Grade, readonly [number, number]>> = Object.freeze({
  exposure: [-4000, 4000],
  contrast: [0, 2000],
  saturation: [0, 2000],
  temperature: [-1000, 1000],
  tint: [-1000, 1000],
  lift: [-500, 500],
  gamma: [200, 5000],
  gain: [0, 4000],
  offset: [-500, 500],
  liftX: [-1000, 1000],
  liftY: [-1000, 1000],
  gammaX: [-1000, 1000],
  gammaY: [-1000, 1000],
  gainX: [-1000, 1000],
  gainY: [-1000, 1000],
  offsetX: [-1000, 1000],
  offsetY: [-1000, 1000],
});

/**
 * Where a clip's picture sits in the frame, all integers: x right and y up
 * in thousandths of the frame, scale in thousandths, rotation anticlockwise
 * in tenths of a degree, crop from each side in thousandths of the picture.
 * IDENTITY_TRANSFORM changes nothing.
 */
export interface Transform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  cropLeft: number;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
}

/** A transform keyframe at a time in the clip's media (flicks). */
export interface TransformKey {
  at: Flicks;
  transform: Transform;
  /** How the transform moves on to the next key; absent means a straight line. */
  ease?: KeyEase;
}

/** How a value travels from one keyframe to the next (set on the earlier key). */
export type KeyEase = "linear" | "in" | "out" | "in-out" | "back" | "bounce" | "hold";

export const KEY_EASES: readonly KeyEase[] = ["linear", "in", "out", "in-out", "back", "bounce", "hold"];

/** A single-number keyframe at a time in the clip's media (flicks). */
export interface LevelKey {
  at: Flicks;
  /** Opacity in thousandths, or volume in millibels. */
  value: number;
  /** How the value moves on to the next key; absent means a straight line. */
  ease?: KeyEase;
}

/** A picture effect that can be keyframed, in thousandths (0..1000). */
export type EffectLevel = "blur" | "sharpen" | "vignette" | "glow" | "grain";

export const EFFECT_LEVELS: readonly EffectLevel[] = ["blur", "sharpen", "vignette", "glow", "grain"];

/** Pan keys run PAN_MIN (-100, left) to 100 (right). */
/** Clip colour labels. */
export type ClipLabel = "red" | "orange" | "yellow" | "green" | "cyan" | "blue" | "purple" | "pink";

export const CLIP_LABELS: readonly ClipLabel[] = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"];

/** Groups of clip settings that Paste attributes copies. */
export type ClipAttribute = "motion" | "opacity" | "color" | "effects" | "keying" | "audio";

export const CLIP_ATTRIBUTES: readonly ClipAttribute[] = ["motion", "opacity", "color", "effects", "keying", "audio"];

export type Level = "opacity" | "volume" | "pan" | EffectLevel;

/** A 3D LUT kept in the project. */
export interface LutView {
  id: string;
  name: string;
  /** Points per side. */
  size: number;
}

/** Transition looks; moves are named by the direction the new picture travels. */
export const DISSOLVE_KINDS = [
  "cross",
  "black",
  "white",
  "wipe-left",
  "wipe-right",
  "wipe-up",
  "wipe-down",
  "slide-left",
  "slide-right",
  "slide-up",
  "slide-down",
  "push-left",
  "push-right",
  "push-up",
  "push-down",
  "zoom",
  "whip-left",
  "whip-right",
  "whip-up",
  "whip-down",
  "spin",
  "blur",
  "zoom-out",
  "glitch",
  "iris",
  "flash",
  "pixelate",
  "door",
  "box",
  "diamond",
  "heart",
] as const;

export type DissolveKind = (typeof DISSOLVE_KINDS)[number];

export const IDENTITY_TRANSFORM: Readonly<Transform> = Object.freeze({
  x: 0,
  y: 0,
  scale: 1000,
  rotation: 0,
  cropLeft: 0,
  cropRight: 0,
  cropTop: 0,
  cropBottom: 0,
});

/** Allowed range of each transform value (crops must also leave some picture). */
export const TRANSFORM_RANGE: Readonly<Record<keyof Transform, readonly [number, number]>> = Object.freeze({
  x: [-2000, 2000],
  y: [-2000, 2000],
  scale: [10, 8000],
  rotation: [-3600, 3600],
  cropLeft: [0, 1000],
  cropRight: [0, 1000],
  cropTop: [0, 1000],
  cropBottom: [0, 1000],
});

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
  /** Stereo position, -100 (left) to 100 (right); absent = centre. */
  pan?: number;
  /** The clip's own sound processing, before its track's; absent = flat and off. */
  /** Colour label; omitted = none. */
  label?: ClipLabel;
  /** The clip's own name on the timeline; absent shows the media file's name. */
  name?: string;
  soundFx?: { eq: [number, number, number]; compressor: boolean; clean: boolean; deEss: boolean; reverb: boolean; limiter: boolean };
  fadeIn: Flicks;
  fadeOut: Flicks;
  /** Cross-dissolve from the clip before it on the track, from this clip's start; 0 = straight cut. */
  dissolve: Flicks;
  /** Colour correction; NEUTRAL_GRADE when never set. Older views may omit it. */
  grade?: Grade;
  /** Position, size, rotation and crop; IDENTITY_TRANSFORM when never set. Older views may omit it. */
  transform?: Transform;
  /** Playback speed in thousandths (100..10000); 1000 when never set. Older views may omit it. */
  speed?: number;
  /** Keep the sound's pitch at speeds other than normal; true when never set. Older views may omit it. */
  keepPitch?: boolean;
  /** Slow motion mixes the two nearest frames; absent when off. */
  frameBlend?: boolean;
  /** Sharpen with the AI upscaler on export (only when smaller than the frame). */
  upscale?: boolean;
  /** Motion blur on movement: shutter in thousandths of a frame (left out when off). */
  motionBlur?: number;
  /** Voice effect on the sound ("deep", "robot", …); left out when off. */
  voice?: string;
  /** Slow motion: make in-between frames with AI on export. */
  interpolate?: boolean;
  /** Background removal keeping "people", the main "subject" or a picked "object"; absent when off. */
  cutout?: Cutout;
  /** Where the "object" was picked: "x,y,flicks" (thousandths of the frame, media time). */
  cutoutAt?: string;
  /** Faces blurred, 1..100; absent when off. */
  faceBlur?: number;
  /** How faces are hidden when faceBlur is on: blurred when left out, "pixelate" or "bar". */
  faceStyle?: "pixelate" | "bar";
  /** A held frame: the picture at sourceIn for the whole clip, silent. Older views may omit it. */
  freeze?: boolean;
  /** The clip's own sound is off (detached to an audio track). Older views may omit it. */
  silent?: boolean;
  /**
   * Plays backwards. sourceIn and media-time keyframes then count from the
   * end of the media (time in the media played in reverse). Older views may omit it.
   */
  reversed?: boolean;
  /** Id of a LUT applied after the grade, or "" (older views may omit it). */
  lut?: string;
  /** How much of the LUT, thousandths. */
  lutMix?: number;
  /** Green/blue screen removal; absent when off. */
  key?: ChromaKey;
  /** Brightness key, when set. Older views may omit it. */
  lumaKey?: LumaKey | null;
  /** Shape mask, when set. Older views may omit it. */
  mask?: ClipMask;
  /** Rounded corners, border and drop shadow; absent when the picture is plain. */
  frame?: ClipFrame;
  /** The frame around the picture is filled with a blurred copy of it; absent when off. */
  blurFill?: boolean;
  /** A title that moves with this video clip's tracked mask (its id); absent when it stays put. */
  follow?: string;
  /** Stop motion: pictures a second the clip steps at (6, 8, 12 or 15), left out when smooth. */
  stopFps?: number;
  /** Mirrored: 1 left to right, 2 upside down, 3 both; left out when as shot. */
  flip?: number;
  /** Switched off: kept on the timeline but not seen, heard or exported. */
  disabled?: boolean;
  /** Sound muted by the user; the picture still plays. Absent = heard. */
  muted?: boolean;
  /** Clips sharing a link id are selected and moved together; absent = not linked. */
  link?: string;
  /** Tone curves; straight when never set. Older views may omit it. */
  curves?: ClipCurves;
  /** HSL qualifier with its correction, when set. Older views may omit it. */
  qualifier?: ClipQualifier | null;
  /** Blur, sharpen and vignette; NO_EFFECTS when never set. Older views may omit it. */
  effects?: ClipEffects;
  /** How the dissolve looks; "cross" when never set. Older views may omit it. */
  dissolveKind?: DissolveKind;
  /** Transform keyframes at media (source) times, sorted; empty = fixed transform. Older views may omit it. */
  transformKeys?: TransformKey[];
  /** Opacity keyframes (thousandths) at media times; empty = fixed opacity. Older views may omit it. */
  opacityKeys?: LevelKey[];
  /** Volume keyframes (millibels) at media times; empty = fixed volume. Older views may omit it. */
  volumeKeys?: LevelKey[];
  /** Pan keyframes (-100 left..100 right) at media times; empty = fixed pan. */
  panKeys?: LevelKey[];
  /** Effect keyframes (thousandths) at media times, by effect; an effect without keys keeps its fixed amount. */
  effectKeys?: Partial<Record<EffectLevel, LevelKey[]>>;
  /** Set on title clips, which have no media (media is ""). */
  title?: TitleStyle | null;
  /** An adjustment layer: no picture; its look applies to the tracks below. */
  adjustment?: boolean;
  /** Tracked mask centre (thousandths) at media times, sorted; omitted when the mask is still. */
  maskPath?: MaskKey[];
}

export interface MaskKey {
  at: Flicks;
  x: number;
  y: number;
}

export interface TrackView {
  id: string;
  kind: TrackKind;
  name: string;
  /** Sound off (a video track's sound too). */
  muted?: boolean;
  /** While any track is soloed, only soloed tracks are heard. */
  solo?: boolean;
  /** A video track's picture is left out of the viewer and export. */
  hidden?: boolean;
  /** Nothing on the track can be changed. Older views may omit it. */
  locked?: boolean;
  /** Fader in millibels, -6000..1200; 0 = unchanged. */
  volumeMb?: number;
  /** Stereo position, -100 (left) to 100 (right); absent = centre. */
  pan?: number;
  /** EQ low shelf, mid bell, high shelf in millibels (-1500..1500). Older views may omit it. */
  eq?: [number, number, number];
  /** Voice compressor on. */
  compressor?: boolean;
  /** Clean-up on: rumble cut and a gate that lowers noise between words. */
  clean?: boolean;
  /** De-esser on: sharp "s" sounds are turned down. Older views may omit it. */
  deEss?: boolean;
  /** Reverb on: a little room around the sound. Older views may omit it. */
  reverb?: boolean;
  /** Limiter on: peaks are held under -1 dBFS. Older views may omit it. */
  limiter?: boolean;
  /** Mix bus the track plays into; omitted = the master. */
  outBus?: string;
  /** Mix bus the track also sends to; omitted = none. */
  sendBus?: string;
  /** Send level in millibels, -6000..1200. Older views may omit it. */
  sendMb?: number;
  clips: ClipView[];
}

/** A mix bus: tracks routed here are summed, processed, then go through its fader to the master. */
export interface MixBusView {
  id: string;
  name: string;
  volumeMb: number;
  muted: boolean;
  eq: [number, number, number];
  compressor: boolean;
  clean: boolean;
  deEss: boolean;
  reverb: boolean;
  limiter: boolean;
}

/** Track processing switches beyond the compressor and clean-up. */
export interface TrackSwitches {
  deEss?: boolean;
  reverb?: boolean;
  limiter?: boolean;
}

/** A named point on the timeline. */
export interface MarkerView {
  id: string;
  at: Flicks;
  name: string;
  /** Colour (a clip label colour); left out for the default. */
  colour?: ClipLabel;
  /** A longer note, such as a review comment; left out when empty. */
  note?: string;
  /** A review note that has been dealt with; left out when not. */
  done?: boolean;
  /** How long a range marker runs from `at`; left out for a point marker. */
  length?: Flicks;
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
  /** Sorted by time. Older views may omit it. */
  markers?: MarkerView[];
  /** Colour look-up tables stored in the project (values via Session.lutData). Older views may omit it. */
  luts?: LutView[];
  /** Saved media pool searches, by name. Older views may omit it. */
  bins?: SmartBinView[];
  /** Favourite parts of media files, by media then start. */
  favourites?: FavouriteView[];
  /** Mix buses, in the order they were added. Older views may omit it. */
  mixBuses?: MixBusView[];
  /** Beats of the music on the timeline (flicks), ascending. Older views may omit it. */
  beats?: Flicks[];
  /** Nested timelines of compound clips. Omitted when there are none. */
  sequences?: SequenceView[];
  /**
   * Set when the session is editing inside a compound clip: `tracks` are
   * then that sequence's tracks. `path` runs from the outermost sequence.
   */
  focus?: { id: string; name: string; media: string; path: { id: string; name: string }[] };
}

/** A compound clip's nested timeline; its clips start at 0. */
export interface SequenceView {
  id: string;
  name: string;
  /** The media entry (fingerprint "seq:<id>") a compound clip plays. */
  media: string;
  tracks: TrackView[];
  /** A timeline of its own (New timeline), not a compound clip. */
  timeline?: boolean;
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
  addStill(name: string, fingerprint: string, duration: number): string;
  addTrack(kind: string, name: string): string;
  insertClip(track: string, media: string, start: number, sourceIn: number, duration: number): string;
  placeSource(track: string, media: string, start: number, sourceIn: number, duration: number, overwrite: boolean): string;
  moveClip(clip: string, track: string, start: number): void;
  trimClip(clip: string, edge: string, delta: number): void;
  deleteClip(clip: string): void;
  rippleDelete(clip: string): void;
  magneticMove(clip: string, track: string, at: number): number;
  rippleDeleteClips(ids: string): void;
  removeRange(from: number, to: number, closeGap: boolean): number;
  rippleTrim(clip: string, edge: string, delta: number): void;
  rollEdit(clip: string, delta: number): void;
  slipClip(clip: string, delta: number): void;
  slideClip(clip: string, delta: number): void;
  splitClip(clip: string, at: number): string;
  /** Cut several clips (JSON list of ids) at one time, in one undo step. */
  splitClips(clipsJson: string, at: number): string[];
  setClipVolume(clip: string, millibels: number): void;
  setClipPan(clips: string, pan: number): void;
  setTransitions(items: string): void;
  setClipVolumes(items: string, label: string): void;
  /** JSON list of [clip, fade in, fade out] in flicks; one undo step. */
  setManyFades(items: string): void;
  setClipLabel(clips: string, label: string): void;
  setClipName(clips: string, name: string): void;
  pasteAttributes(from: string, to: string, attributes: string): void;
  removeAttributes(clips: string, attributes: string): void;
  setTrackPan(track: string, pan: number): void;
  setClipFades(clip: string, fadeIn: number, fadeOut: number): void;
  setClipDissolve(clip: string, length: number): void;
  setClipGrade(clip: string, grade: string): void;
  setClipGrades(gradesJson: string, label: string): void;
  setClipTransform(clip: string, transform: string): void;
  setClipTransforms(listJson: string, label: string): void;
  setClipFollow(clip: string, target: string): void;
  setClipsBlurFill(clipsJson: string, on: boolean, label: string): number;
  setClipsStopMotion(clipsJson: string, fps: number): number;
  setClipsFlip(clipsJson: string, flip: number): number;
  setClipsDisabled(clipsJson: string, disabled: boolean): number;
  setClipsMuted(clipsJson: string, muted: boolean): number;
  linkClips(clipsJson: string): string;
  unlinkClips(clipsJson: string): number;
  setClipFrames(clipsJson: string, radius: number, border: number, borderColor: string, shadow: number, label: string): number;
  fitToFill(clip: string, length: number): number;
  blurCopyAbove(clip: string, from: number, to: number, ellipse: boolean, x: number, y: number, width: number, height: number, feather: number, blur: number, label: string): string[];
  cutoutCopyAbove(clip: string, from: number, to: number, cutout: string, label: string): string[];
  spotlightCopyAbove(clip: string, from: number, to: number, ellipse: boolean, x: number, y: number, width: number, height: number, feather: number, dim: number, label: string): string[];
  arrangeClips(listJson: string, start: number, label: string): string[];
  setManyTransformKeys(listJson: string, label: string): void;
  setClipSpeed(clip: string, speed: number): void;
  setClipKeepPitch(clip: string, keep: boolean): void;
  setClipFrameBlend(clip: string, on: boolean): void;
  setClipUpscale(clip: string, on: boolean): void;
  setClipMotionBlur(clip: string, shutter: number): void;
  setClipVoice(clip: string, voice: string): void;
  setClipSlowFrames(clip: string, mode: SlowFrames): void;
  setClipCutout(clip: string, kind: string): void;
  setClipCutoutObject(clip: string, x: number, y: number, at: number): void;
  setClipFaceBlur(clip: string, amount: number): void;
  setClipFaceStyle(clip: string, style: string): void;
  setClipReversed(clip: string, reversed: boolean): void;
  boomerang(clip: string, bounces: number): string[];
  joinClip(clip: string): string;
  /** `[blur, sharpen, vignette, glow, grain, denoise]`. */
  setClipEffects(clip: string, fx: Uint16Array): void;
  applyLook(clip: string, gradeJson: string, curvesJson: string, fx: Uint16Array, label: string): void;
  importTimeline(json: string): string[];
  applyLookTo(clipsJson: string, lookJson: string, label: string): void;
  setMediaMeta(media: string, rating: number, tagsJson: string, note: string): void;
  replaceMedia(old: string, media: string): number;
  replaceClipMedia(clips: string, media: string, label: string): number;
  addBin(name: string, query: string): string;
  addFavourite(media: string, from: number, to: number, name: string): string;
  renameFavourite(id: string, name: string): void;
  deleteFavourite(id: string): void;
  setBin(bin: string, name: string, query: string): void;
  deleteBin(bin: string): void;
  setClipKey(clip: string, color: number, tolerance: number, softness: number, spill: number): void;
  setClipCurves(clip: string, json: string): void;
  setClipLumaKey(clip: string, on: boolean, low: number, high: number, softness: number): void;
  setClipQualifier(clip: string, json: string): void;
  setClipMask(clip: string, on: boolean, ellipse: boolean, x: number, y: number, width: number, height: number, feather: number, invert: boolean): void;
  freezeFrame(clip: string, at: number, hold: number): string;
  detachAudio(clip: string): string;
  splitEdit(left: string, right: string, offset: number): string[];
  addLut(name: string, size: number, data: Uint16Array): string;
  lutData(id: string): Uint16Array | undefined;
  removeLut(id: string): void;
  setClipLut(clip: string, lut: string | undefined, mix: number): void;
  setTransformKey(clip: string, at: number, transform: string): void;
  deleteTransformKey(clip: string, at?: number): void;
  setKeyEase(clip: string, prop: string, at: number | undefined, ease: string): void;
  setLevelKey(clip: string, level: string, at: number, value: number): void;
  setLevelKeys(level: string, edits: string, label: string): void;
  bleep(tone: string, ranges: Float64Array, mutesJson: string): string[];
  makeSlideshow(track: string, start: number, slidesJson: string, musicJson: string): string[];
  setTransformKeys(clip: string, keys: string, label: string): void;
  removeMedia(media: string): void;
  removeMediaMany(mediaJson: string): number;
  moveKey(clip: string, prop: string, from: number, to: number): void;
  renameMedia(media: string, name: string): void;
  deleteLevelKey(clip: string, level: string, at?: number): void;
  pasteClips(items: string): string;
  pasteInsert(items: string, at: number): string;
  insertSpace(at: number, span: number): void;
  setDissolveKind(clip: string, kind: string): void;
  renameTrack(track: string, name: string): void;
  moveClips(items: string): void;
  retimeClips(items: string, label: string): void;
  deleteClips(ids: string): void;
  makeCompound(ids: string, name: string): string;
  rollbackPending(): boolean;
  detachAndReplaceMedia(clip: string, media: string, label: string): string;
  breakCompound(clip: string): string;
  renameSequence(seq: string, name: string): void;
  newSequence(name: string): string;
  deleteSequence(seq: string): void;
  addSequenceTrack(seq: string, kind: string, name: string): string;
  deleteTrack(track: string): void;
  moveTrack(track: string, to: number): void;
  duplicateTrack(track: string): string;
  setSettings(name: string, fpsNum: number, fpsDen: number, width: number, height: number): void;
  setTrackFlags(track: string, muted: boolean, solo: boolean, hidden: boolean, locked: boolean): void;
  setTrackVolume(track: string, millibels: number): void;
  setTrackFx(track: string, eqLow: number, eqMid: number, eqHigh: number, switches: number): void;
  setClipSoundFx(clips: string, eqLow: number, eqMid: number, eqHigh: number, switches: number): void;
  addMixBus(name: string): string;
  setMixBus(bus: string, name: string, millibels: number, muted: boolean): void;
  setMixBusFx(bus: string, eqLow: number, eqMid: number, eqHigh: number, switches: number): void;
  deleteMixBus(bus: string): void;
  routeTrack(track: string, out: string, send: string, sendMb: number): void;
  addMarker(at: number, name: string): string;
  setBeats(beats: Float64Array): void;
  setMarker(id: string, at: number, name: string): void;
  setMarkerNote(id: string, colour: string, note: string, done: boolean): void;
  addRangeMarker(from: number, to: number, name: string): string;
  setMarkerLength(id: string, length: number): void;
  addMarkers(list: string): string[];
  deleteMarker(id: string): void;
  insertTitle(track: string, start: number, duration: number, text: string): string;
  insertStyledTitle(track: string, start: number, duration: number, style: string, label: string): string;
  stackTitles(start: number, duration: number, styles: string, label: string): string[];
  setTitle(clip: string, styleJson: string): void;
  setTitles(listJson: string, label: string): void;
  restyleTitlesLike(clip: string, styleJson: string): number;
  insertAdjustment(track: string, start: number, duration: number): string;
  setMaskPath(clip: string, flat: Float64Array): void;
  speedRamp(clip: string, speeds: Uint32Array): string[];
  splitClipAt(clip: string, times: Float64Array): string[];
  splitAtTimes(times: Float64Array): number;
  repeatClip(clip: string, until: number): string[];
  cutRanges(clip: string, ranges: Float64Array): number;
  speedUpRanges(clip: string, ranges: Float64Array, times: number, label: string): number;
  remixClip(clip: string, pieces: Float64Array, joinFade: number, endFade: number, label: string): string[];
  importSubtitles(name: string, cuesJson: string, styleJson: string): string;
  importCaptions(name: string, cuesJson: string, styleJson: string): string;
  importTranslation(name: string, cuesJson: string, styleJson: string, source: string): string;
  removeRanges(ranges: Float64Array, label: string): number;
  setClipOpacity(clip: string, opacity: number): void;
  setClipBlend(clip: string, blend: string): void;
  undo(): string | undefined;
  redo(): string | undefined;
  history(): string[];
  redoHistory(): string[];
  toBytes(): Uint8Array;
  viewJson(): string;
  free(): void;
}

/** The wasm module's `Project` constructor and loader. */
export interface ProjectFactory {
  create(s: ProjectSettings): ProjectCore;
  open(bytes: Uint8Array): ProjectCore;
}

/**
 * Luma key: the picture stays where its brightness is from `low` to `high`
 * (thousandths) and fades to see-through over `softness` (0..500) beyond them.
 */
export interface LumaKey {
  low: number;
  high: number;
  softness: number;
}

/** Keep the bright parts, drop near-black (light leaks, fire, sparks shot on black). */
export const KEY_OUT_BLACK: Readonly<LumaKey> = Object.freeze({ low: 80, high: 1000, softness: 120 });
/** Keep the dark parts, drop near-white (ink, text or logos on white paper). */
export const KEY_OUT_WHITE: Readonly<LumaKey> = Object.freeze({ low: 0, high: 920, softness: 120 });

/** Chroma key: `color` is 0xRRGGBB; tolerance, softness and spill are thousandths (0..1000). */
export interface ChromaKey {
  color: number;
  tolerance: number;
  softness: number;
  spill: number;
}

/** A curve point: input, output in thousandths of the display range. */
export type CurvePoint = [number, number];

/** Tone curves on display values; an empty list is the straight line. */
export interface ClipCurves {
  master: CurvePoint[];
  red: CurvePoint[];
  green: CurvePoint[];
  blue: CurvePoint[];
  /**
   * Hue-vs curves: input is the hue (0..1000 once round, wrapping), output
   * 500 is no change. Hue vs hue turns the hue up to half a turn either
   * way; hue vs saturation and hue vs luminance scale from 0 to twice.
   * Older views may omit them.
   */
  hueHue?: CurvePoint[];
  hueSat?: CurvePoint[];
  hueLum?: CurvePoint[];
}

/**
 * An HSL qualifier: the colours within a hue band (centre and half-width in
 * degrees), a saturation range and a brightness range (thousandths), with a
 * soft edge (thousandths, up to 500), get their own correction: hue shift in
 * degrees (-180..180), saturation in thousandths (1000 unchanged, up to 2000)
 * and a brightness offset in thousandths (-500..500).
 */
export interface ClipQualifier {
  hue: number;
  hueWidth: number;
  satMin: number;
  satMax: number;
  lumaMin: number;
  lumaMax: number;
  soft: number;
  hueShift: number;
  sat: number;
  luma: number;
}

export const DEFAULT_QUALIFIER: Readonly<ClipQualifier> = Object.freeze({
  hue: 0,
  hueWidth: 30,
  satMin: 150,
  satMax: 1000,
  lumaMin: 0,
  lumaMax: 1000,
  soft: 100,
  hueShift: 0,
  sat: 1000,
  luma: 0,
});

export const STRAIGHT_CURVES: Readonly<ClipCurves> = Object.freeze({ master: [], red: [], green: [], blue: [], hueHue: [], hueSat: [], hueLum: [] });

/**
 * A picture's frame, as picture-in-picture and camera bubbles have. Sizes
 * are thousandths of the shorter side of the (cropped) picture.
 */
export interface ClipFrame {
  /** Corner roundness: 0 square, 1000 fully round (a square picture becomes a circle). */
  radius: number;
  /** Border width, 0 (none) to 100. */
  border: number;
  /** Border colour, "#rrggbb". */
  borderColor: string;
  /** Drop shadow strength, 0 (none) to 1000. */
  shadow: number;
}

/**
 * A rectangle or ellipse over a clip's picture: centre and size in
 * thousandths of the picture (so it follows the clip's transform), a soft
 * edge of `feather` thousandths of the width (0..500) inward, and `invert`
 * to cut the shape out instead of keeping it.
 */
export interface ClipMask {
  /** Saved masks are "rect" or "ellipse"; "diamond" and "heart" are drawn for reveal transitions only. */
  shape: "rect" | "ellipse" | "diamond" | "heart";
  x: number;
  y: number;
  width: number;
  height: number;
  feather: number;
  invert: boolean;
}

/** A centred oval that suits a spotlight or a face. */
export const DEFAULT_MASK: ClipMask = { shape: "ellipse", x: 500, y: 500, width: 500, height: 700, feather: 60, invert: false };

/** A green screen with settings that suit most footage (same as the engine's ChromaKey::GREEN). */
export const GREEN_KEY: ChromaKey = { color: 0x00b140, tolerance: 200, softness: 100, spill: 500 };

/** Picture effects in thousandths (0 = off). Blur 1000 is 2% of the picture's width. */
/** A clip read from another editor's timeline file; times in flicks. */
export interface ImportClip {
  media: string;
  start: Flicks;
  /** As stored on a clip: for a reversed clip it counts from the media's end. */
  sourceIn: Flicks;
  duration: Flicks;
  /** Thousandths; 1000 when left out. */
  speed?: number;
  reversed?: boolean;
  dissolve?: Flicks;
  /** Picture only: the clip's sound is left out. */
  silent?: boolean;
}

/** Another editor's timeline, ready to add as new tracks (bottom video track first, as in a view). */
export interface ImportTimeline {
  tracks: { kind: TrackKind; name: string; clips: ImportClip[] }[];
  markers: { at: Flicks; name: string }[];
  /** Undo step name; "Import timeline" when left out. */
  label?: string;
}

/** A clip's whole colour look, as kept in the stills gallery; lut "" = none. */
export interface Look {
  grade: Grade;
  curves: ClipCurves;
  effects: ClipEffects;
  qualifier: ClipQualifier | null;
  lut: string;
  /** Thousandths. */
  lutMix: number;
}

export interface ClipEffects {
  blur: number;
  sharpen: number;
  vignette: number;
  /** Soft light spilling from the bright parts. */
  glow: number;
  /** Film grain, different every frame. */
  grain: number;
  /** Smooths sensor noise, keeping edges (left out when off). */
  denoise?: number;
  /** Softens skin-coloured areas only (left out when off). */
  smoothSkin?: number;
  /** Red and blue pulled apart from green, a lens or glitch look (left out when off). */
  rgbSplit?: number;
  /** Handheld camera shake (left out when off). */
  shake?: number;
  /** Colours flattened into a few bold bands (left out when off). */
  posterize?: number;
  /** VHS (left out when off). */
  vhs?: number;
  /** Kaleidoscope (left out when off). */
  kaleidoscope?: number;
  /** Miniature (tilt-shift) (left out when off). */
  tiltShift?: number;
  /** Lens bulge (left out when off). */
  bulge?: number;
  /** Glitch (left out when off). */
  glitch?: number;
  /** Halftone (left out when off). */
  halftone?: number;
  /** Zoom blur (left out when off). */
  zoomBlur?: number;
  /** Cartoon (left out when off). */
  cartoon?: number;
  /** Pixelate (left out when off). */
  pixelate?: number;
  /** Sketch (left out when off). */
  sketch?: number;
  /** Ripple (left out when off). */
  ripple?: number;
  /** Neon edges (left out when off). */
  neonEdges?: number;
  /** Swirl (left out when off). */
  swirl?: number;
  /** Outline (left out when off). */
  outline?: number;
  /** Drop shadow (left out when off). */
  dropShadow?: number;
  /** Lens flare (left out when off). */
  lensFlare?: number;
}

export const NO_EFFECTS: ClipEffects = { blur: 0, sharpen: 0, vignette: 0, glow: 0, grain: 0 };
