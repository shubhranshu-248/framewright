import { EFFECT_LEVELS, NO_EFFECTS, flicksToSeconds, type BlendMode, type ChromaKey, type ClipCurves, type ClipEffects, type ClipQualifier, type LumaKey, type ClipFrame, type ClipMask, type ClipView, type Grade, type ProjectView, type TitleStyle, type Transform, IDENTITY_TRANSFORM } from "@framewright/engine-wasm";

import { keySecs, levelAt, transformAt } from "./keyframes";
import { spectrumAt } from "./spectrum";
import { fillTokens, hasTokens } from "./title-tokens";
import { realSecs } from "./reverse";
import { animateTitle } from "./title-anim";
import { maskPathAt, trackedMask } from "./mask-path";
import { curvesIdentity } from "../color/curves";
import { facesName, packName } from "../ai/matte-pack";
import type { FaceHide } from "./faces";
import { flattenView } from "./compound";
import { shaken } from "./shake";
import { mediaOf } from "./media-index";

export interface VideoHit {
  clipId: string;
  mediaId: string;
  /** Time in the source file to show, seconds. */
  sourceSecs: number;
  /** Where the clip sits on the timeline, seconds. */
  clipStartSecs: number;
  clipEndSecs: number;
  /** Source seconds per timeline second (clip speed). */
  speed: number;
  /**
   * Plays backwards: `sourceSecs` then counts from the end of the media,
   * whose length is `mediaSecs` (see reverse.ts).
   */
  reversed?: boolean;
  mediaSecs?: number;
}

/** The real media time to decode for a hit. */
export function frameSecs(h: { sourceSecs: number; reversed?: boolean; mediaSecs?: number }): number {
  return h.reversed ? realSecs(h.mediaSecs ?? 0, h.sourceSecs) : h.sourceSecs;
}

/** A clip's speed as a plain factor (1 = normal). */
export function speedOf(c: { speed?: number; freeze?: boolean }): number {
  if (c.freeze) return 0;
  return (c.speed ?? 1000) / 1000;
}

/**
 * The video clip seen at timeline time `t`: the top-most video track wins
 * (tracks are listed bottom first, so V2 covers V1).
 */
export function videoAt(full: ProjectView, t: number): VideoHit | null {
  const view = flattenView(full);
  for (let i = view.tracks.length - 1; i >= 0; i--) {
    const track = view.tracks[i]!;
    if (track.kind !== "video" || track.hidden) continue;
    for (const c of track.clips) {
      const start = flicksToSeconds(c.start);
      const end = start + flicksToSeconds(c.duration);
      if (t >= start && t < end) {
        return {
          clipId: c.id,
          mediaId: c.media,
          sourceSecs: flicksToSeconds(c.sourceIn) + (t - start) * speedOf(c),
          clipStartSecs: start,
          clipEndSecs: end,
          speed: speedOf(c),
          ...reversal(view, c),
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
  /** Title clips are drawn, not decoded. */
  title: TitleStyle | null;
  /** A plain colour layer ("#000000"), for dips; no media. */
  solid?: string;
  /** Fingerprint of a still picture, drawn rather than decoded. */
  picture?: string;
  /** An adjustment layer: its look applies to the layers below. */
  adjust?: boolean;
  grade: Grade | undefined;
  transform: Transform | undefined;
  /** Motion blur: where the picture is when the shutter opens and closes. */
  motion?: MotionSpan | undefined;
  /** A LUT after the grade: its id and how much of it (0..1). */
  lut?: { id: string; mix: number } | undefined;
  /** Chroma key, when set. */
  key?: ChromaKey | undefined;
  /** Shape mask, when set. */
  mask?: ClipMask | undefined;
  /** Rounded corners, border and drop shadow, when set. */
  frame?: ClipFrame | undefined;
  /** Fill the frame around the picture with a blurred copy of it. */
  blurFill?: boolean | undefined;
  /** Mirrored: 1 left to right, 2 upside down, 3 both. */
  flip?: number | undefined;
  /** Tone curves, when any is bent. */
  curves?: ClipCurves | undefined;
  /** HSL qualifier, when set. */
  qualifier?: ClipQualifier | undefined;
  /** Luma key, when set. */
  lumaKey?: LumaKey | undefined;
  /** Viewer only: show the qualifier's selection. */
  highlight?: boolean | undefined;
  /** Blur, sharpen, vignette, when any is set. */
  effects?: ClipEffects | undefined;
  /** Export mixes the two nearest source frames (smoother slow motion). */
  frameBlend?: boolean;
  /** Sharpen with the AI upscaler on export. */
  upscale?: boolean;
  /** Slow motion: AI in-between frames on export. */
  interpolate?: boolean;
  /** Background removal: the matte pack to take the frame's alpha from. */
  cutout?: string;
  /** Face blur: the found faces' file name, the strength 1..100 and how they are hidden. */
  faces?: FaceHide;
}

/** Every video clip under `t`, bottom track first, as compositor layers. */
/**
 * Fade level of a clip at timeline time `t`: 0 at the clip's edges, 1 once
 * its fade-in is over and until its fade-out begins (linear, like a dissolve).
 */
export function fadeLevel(startSecs: number, durationSecs: number, fadeInSecs: number, fadeOutSecs: number, t: number): number {
  const into = t - startSecs;
  const left = startSecs + durationSecs - t;
  let g = 1;
  if (fadeInSecs > 0 && into < fadeInSecs) g = Math.min(g, Math.max(0, into / fadeInSecs));
  if (fadeOutSecs > 0 && left < fadeOutSecs) g = Math.min(g, Math.max(0, left / fadeOutSecs));
  return g;
}

export function videoLayersAt(full: ProjectView, t: number): LayerHit[] {
  const view = flattenView(full);
  const out: LayerHit[] = [];
  for (const track of view.tracks) {
    if (track.kind !== "video" || track.hidden) continue;
    const clips = track.clips;
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i]!;
      const start = flicksToSeconds(c.start);
      const end = start + flicksToSeconds(c.duration);
      if (t < start || t >= end) continue;
      const prev = i > 0 ? clips[i - 1]! : null;
      const dissolve = prev && prev.start + prev.duration === c.start ? flicksToSeconds(c.dissolve ?? 0) : 0;
      const kind = c.dissolveKind ?? "cross";
      const f = dissolve > 0 ? Math.min(1, (t - start) / dissolve) : 1;
      const dipping = dissolve > 0 && (kind === "black" || kind === "white") && f < 1;
      const move = dissolve > 0 && f < 1 ? transitionMove(kind, f) : null;
      // Inside a dissolve the clip before the cut carries on underneath
      // (for a dip, only until the colour covers it, halfway).
      if (prev && dissolve > 0 && t < start + dissolve && (!dipping || f < 0.5)) {
        const pStart = flicksToSeconds(prev.start);
        const under = hitFor(view, prev, pStart, start + dissolve, t, opacityAt(prev, t));
        if (move?.outgoing) {
          const base = under.transform;
          under.transform = moveTransform(base, move.outgoing);
          if (move.smear) under.motion = smearOf(base, kind, f, dissolve, view, "outgoing") ?? under.motion;
        }
        if (kind === "blur") under.effects = blurred(under.effects, f);
        if (kind === "pixelate") under.effects = pixelated(under.effects, f);
        if (move?.split) under.effects = split(under.effects, move.split);
        out.push(under);
      }
      if (dipping) {
        // The colour rises over the old picture, then the new picture rises over it.
        out.push(solidHit(c.id, kind === "white" ? "#ffffff" : "#000000", f < 0.5 ? 2 * f : 1, start, start + dissolve));
        if (f < 0.5) break;
      }
      const next = clips[i + 1];
      const tail = next && c.start + c.duration === next.start ? flicksToSeconds(next.dissolve ?? 0) : 0;
      // Moves bring the new picture in whole; only blends and dips fade it.
      const ramp = dissolve > 0 && !move ? (dipping ? Math.max(0, 2 * f - 1) : f) : move ? move.opacity : 1;
      const hit = hitFor(
        view,
        c,
        start,
        end + tail,
        t,
        opacityAt(c, t) * ramp * fadeLevel(start, end - start, flicksToSeconds(c.fadeIn ?? 0), flicksToSeconds(c.fadeOut ?? 0), t),
      );
      if (move) {
        const base = hit.transform;
        hit.transform = moveTransform(base, move.incoming);
        if (move.smear) hit.motion = smearOf(base, kind, f, dissolve, view, "incoming") ?? hit.motion;
      }
      if (kind === "blur" && dissolve > 0 && f < 1) hit.effects = blurred(hit.effects, f);
      if (kind === "pixelate" && dissolve > 0 && f < 1 && f >= 0.5) hit.effects = pixelated(hit.effects, f);
      if (move?.split) hit.effects = split(hit.effects, move.split);
      if (move?.iris !== undefined) hit.mask = irisMask(move.iris, view.width, view.height);
      if (move?.reveal) hit.mask = squareReveal(move.reveal, view.width / view.height);
      out.push(hit);
      if (move?.flash) out.push(solidHit(c.id, "#ffffff", move.flash, start, start + dissolve));
      break;
    }
  }
  return out;
}

/** Offsets (thousandths of the frame, y up), extra crop and scale for one side of a move. */
export interface MoveStep {
  x: number;
  y: number;
  cropLeft: number;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
  /** Scale factor (1 = unchanged). */
  scale: number;
  /** Extra turn, tenths of a degree. */
  rotation?: number;
}

const STILL: MoveStep = { x: 0, y: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, scale: 1 };

/** The strongest blur a "blur" transition reaches, halfway through (effect units). */
export const BLUR_PEAK = 1000;

/** Effects with at least `amount` RGB split (a glitch). */
export function split(fx: ClipEffects | undefined, amount: number): ClipEffects {
  const base = fx ?? NO_EFFECTS;
  return { ...base, rgbSplit: Math.max(base.rgbSplit ?? 0, Math.round(amount)) };
}

/** A steady pseudo-random number in [0, 1) for step `i` of a glitch. */
function glitchRand(i: number, k: number): number {
  let h = Math.imul(i + 7, 0x9e3779b1) ^ Math.imul(k + 3, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/**
 * The circle of a circle reveal at progress `p` (0..1), for a `w` x `h`
 * frame: centred, growing from nothing until it covers the corners, with a
 * soft edge. Sizes are fractions of the width and height, so it stays round.
 */
export function irisMask(p: number, w: number, h: number): ClipMask {
  const r = Math.hypot(w / 2, h / 2) * 1.05 * p;
  return { shape: "ellipse", x: 500, y: 500, width: Math.max(1, Math.round((2 * r * 1000) / w)), height: Math.max(1, Math.round((2 * r * 1000) / h)), feather: 15, invert: false };
}

/**
 * The window the new picture shows through for a "door" (a band that opens
 * from the middle to both sides), "box" (a rectangle that grows from the
 * middle), "diamond" or "heart" transition at eased progress `p`.
 */
export function revealMask(kind: "door" | "box" | "diamond" | "heart", p: number): ClipMask {
  const q = Math.min(1, Math.max(0, p));
  // A diamond must pass twice the frame to cover its corners; a heart, more.
  if (kind === "diamond" || kind === "heart") {
    const reach = kind === "diamond" ? 2400 : 3200;
    const size = Math.max(1, Math.round(reach * q));
    return { shape: kind, x: 500, y: kind === "heart" ? 470 : 500, width: size, height: size, feather: 6, invert: false };
  }
  const size = Math.max(1, Math.round(1000 * q));
  return { shape: "rect", x: 500, y: 500, width: size, height: kind === "door" ? 1000 : size, feather: 4, invert: false };
}

/** A heart or diamond reveal made as tall in pixels as it is wide, on a picture `aspect` wide. */
export function squareReveal(m: ClipMask, aspect: number): ClipMask {
  return m.shape === "heart" || m.shape === "diamond" ? { ...m, height: Math.max(1, Math.round(m.height * aspect)) } : m;
}

/** How bright the white of a flash is at progress `f`: full at the cut, gone by the ends. */
export function flashAt(f: number): number {
  const d = (f - 0.5) / (f < 0.5 ? 0.18 : 0.3);
  const v = Math.exp(-d * d * 2.5);
  return v < 0.01 ? 0 : v;
}

/** How many times a glitch jumps between the pictures over the transition. */
export const GLITCH_STEPS = 14;

/** Peak pixelate amount in the middle of a pixelate transition. */
export const PIXEL_PEAK = 700;

/** Pixelate for a pixelate transition at progress `f`: blocks grow to the cut, then shrink. */
export function pixelated(fx: ClipEffects | undefined, f: number): ClipEffects {
  const amount = Math.round(Math.sin(Math.PI * Math.min(1, Math.max(0, f))) * PIXEL_PEAK);
  const base = fx ?? NO_EFFECTS;
  return { ...base, pixelate: Math.max(base.pixelate ?? 0, amount) };
}

/** Effects with the blur of a "blur" transition at progress `f` added: none at the ends, most at the middle. */
export function blurred(fx: ClipEffects | undefined, f: number): ClipEffects {
  const amount = Math.round(Math.sin(Math.PI * Math.min(1, Math.max(0, f))) * BLUR_PEAK);
  const base = fx ?? NO_EFFECTS;
  return { ...base, blur: Math.max(base.blur, amount) };
}

/**
 * Motion blur for one side of a whip or spin: where the picture is a frame before
 * and after `f`, so the move smears along its path.
 */
export function smearOf(
  base: Transform | undefined,
  kind: string,
  f: number,
  dissolveSecs: number,
  view: Pick<ProjectView, "fpsNum" | "fpsDen">,
  side: "incoming" | "outgoing",
): MotionSpan | undefined {
  if (dissolveSecs <= 0) return undefined;
  const df = view.fpsDen / view.fpsNum / dissolveSecs;
  const at = (p: number) => {
    const m = transitionMove(kind, Math.min(1, Math.max(0, p)));
    const step = m?.[side];
    return step ? moveTransform(base, step) : (base ?? IDENTITY_TRANSFORM);
  };
  const from = at(f - df);
  const to = at(f + df);
  if (from.x === to.x && from.y === to.y && from.rotation === to.rotation && from.scale === to.scale) return undefined;
  return { from, now: at(f), to };
}

/**
 * How a moving transition places the incoming picture (and the outgoing one,
 * for pushes) at progress `f` (0..1). Null for blends and dips. Directions
 * name where the new picture travels: "slide-left" comes in from the right.
 */
export function transitionMove(
  kind: string,
  f: number,
): { incoming: MoveStep; outgoing?: MoveStep; opacity: number; smear?: boolean; split?: number; iris?: number; flash?: number; reveal?: ClipMask } | null {
  const [style, dir] = kind.split("-") as [string, string | undefined];
  let e = f * f * (3 - 2 * f); // ease in and out
  // A whip is all speed in the middle: ease twice, so the ends hold still.
  if (style === "whip") e = e * e * (3 - 2 * e);
  const rest = 1 - e;
  if (kind === "zoom") return { incoming: { ...STILL, scale: Math.max(0.01, e) }, opacity: Math.min(1, f * 3), smear: true };
  if (kind === "zoom-out") {
    // The new picture lands from close up, shrinking to fit.
    return { incoming: { ...STILL, scale: 1 + 2 * rest }, opacity: Math.min(1, f * 3), smear: true };
  }
  if (kind === "iris") return { incoming: STILL, opacity: 1, iris: e };
  if (kind === "door" || kind === "box" || kind === "diamond" || kind === "heart") return { incoming: STILL, opacity: 1, reveal: revealMask(kind, e) };
  if (kind === "pixelate") {
    // Blocks grow on the old picture, cut at the middle, shrink on the new one.
    return { incoming: STILL, opacity: f >= 0.5 ? 1 : 0 };
  }
  if (kind === "flash") {
    // A hard cut in the middle under a burst of white that fades fast.
    return { incoming: STILL, opacity: f >= 0.5 ? 1 : 0, flash: flashAt(f) };
  }
  if (kind === "glitch") {
    // Jumps between the pictures in steps, jolting sideways with the colours
    // split, strongest in the middle; the new picture holds from 70% on.
    const step = Math.min(GLITCH_STEPS - 1, Math.floor(f * GLITCH_STEPS));
    const peak = 1 - Math.abs(2 * f - 1);
    const showNew = f >= 0.7 || (f > 0.2 && glitchRand(step, 0) < f);
    const jolt = Math.round((glitchRand(step, 1) - 0.5) * 160 * peak);
    return {
      incoming: { ...STILL, x: jolt },
      outgoing: { ...STILL, x: -jolt },
      opacity: showNew ? 1 : 0,
      split: 1000 * peak,
    };
  }
  if (style === "spin") {
    // One full turn in, growing from a third of the size.
    return { incoming: { ...STILL, scale: 0.3 + 0.7 * e, rotation: Math.round(-rest * 3600) }, opacity: Math.min(1, f * 3), smear: true };
  }
  // Unit vector of travel, in frame thousandths with y up.
  const v = dir === "left" ? [-1, 0] : dir === "right" ? [1, 0] : dir === "up" ? [0, 1] : dir === "down" ? [0, -1] : null;
  if (!v) return null;
  const [vx, vy] = v as [number, number];
  if (style === "wipe") {
    // The edge travels in the move's direction, uncovering the new picture behind it.
    const cut = Math.round(rest * 1000);
    return {
      incoming: {
        ...STILL,
        cropLeft: vx < 0 ? cut : 0,
        cropRight: vx > 0 ? cut : 0,
        cropTop: vy > 0 ? cut : 0,
        cropBottom: vy < 0 ? cut : 0,
      },
      opacity: 1,
    };
  }
  if (style !== "slide" && style !== "push" && style !== "whip") return null;
  const incoming = { ...STILL, x: Math.round(-vx * rest * 1000), y: Math.round(-vy * rest * 1000) };
  if (style === "slide") return { incoming, opacity: 1 };
  const outgoing = { ...STILL, x: Math.round(vx * e * 1000), y: Math.round(vy * e * 1000) };
  return style === "whip" ? { incoming, outgoing, opacity: 1, smear: true } : { incoming, outgoing, opacity: 1 };
}

/** A clip transform with a move step applied on top. */
export function moveTransform(t: Transform | undefined, m: MoveStep): Transform {
  const b = t ?? { x: 0, y: 0, scale: 1000, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 };
  const left = Math.max(b.cropLeft, m.cropLeft);
  const right = Math.min(Math.max(b.cropRight, m.cropRight), 1000 - left);
  const top = Math.max(b.cropTop, m.cropTop);
  const bottom = Math.min(Math.max(b.cropBottom, m.cropBottom), 1000 - top);
  return {
    x: b.x + m.x,
    y: b.y + m.y,
    scale: Math.max(1, Math.round(b.scale * m.scale)),
    rotation: b.rotation + (m.rotation ?? 0),
    cropLeft: left,
    cropRight: right,
    cropTop: top,
    cropBottom: bottom,
  };
}

/** A clip's picture effects at timeline time `t` (keyed ones from their keys); undefined when all are off. */
export function effectsAt(c: ClipView, t: number): ClipEffects | undefined {
  let fx = c.effects;
  if (c.effectKeys) {
    const at = keySecs(c, t);
    fx = { ...(fx ?? NO_EFFECTS) };
    for (const l of EFFECT_LEVELS) {
      const keys = c.effectKeys[l];
      if (keys?.length) fx[l] = Math.round(levelAt(keys, at)!);
    }
  }
  return fx && (fx.blur || fx.sharpen || fx.vignette || fx.glow || fx.grain || fx.denoise || fx.smoothSkin || fx.rgbSplit || fx.posterize || fx.vhs || fx.kaleidoscope || fx.tiltShift || fx.bulge || fx.glitch || fx.halftone || fx.zoomBlur || fx.cartoon || fx.pixelate || fx.sketch || fx.ripple || fx.neonEdges || fx.swirl || fx.outline || fx.dropShadow || fx.lensFlare) ? fx : undefined;
}

/** A clip's own opacity (0..1) at timeline time `t`, from its keyframes when it has any. */
export function opacityAt(c: ClipView, t: number): number {
  const keys = c.opacityKeys;
  if (!keys?.length) return (c.opacity ?? 1000) / 1000;
  return levelAt(keys, keySecs(c, t))! / 1000;
}

function solidHit(clipId: string, color: string, opacity: number, startSecs: number, endSecs: number): LayerHit {
  return {
    clipId: `${clipId}:dip`,
    mediaId: "",
    sourceSecs: 0,
    clipStartSecs: startSecs,
    clipEndSecs: endSecs,
    speed: 1,
    opacity,
    blend: "normal",
    title: null,
    solid: color,
    grade: undefined,
    transform: undefined,
  };
}

/**
 * A layer for clip `c` at time `t`. `endSecs` may run past the clip when the
 * next clip dissolves from it, so the decoder keeps going across the cut; the
 * source time stops at the end of the media (a held frame) if it runs out.
 */
function pictureOf(view: ProjectView, c: ClipView): string | undefined {
  if (!c.freeze) return undefined;
  const m = mediaOf(view, c.media);
  return m?.still ? m.fingerprint : undefined;
}

function reversal(view: ProjectView, c: ClipView): { reversed?: boolean; mediaSecs?: number } {
  if (!c.reversed) return {};
  const m = mediaOf(view, c.media);
  return { reversed: true, mediaSecs: m ? flicksToSeconds(m.duration) : 0 };
}

/** Where a moving picture is when the shutter opens, at the frame, and when it closes. */
export interface MotionSpan {
  from: Transform;
  now: Transform;
  to: Transform;
}

/**
 * How far a title that follows a tracked mask has moved at timeline time
 * `t`, in Transform units (thousandths of the frame, y up): the mask's
 * movement since the title (or the followed clip) began, scaled by the
 * followed clip's size. Null when there is nothing to follow.
 */
function title0Follow(view: ProjectView, c: ClipView, t: number): { x: number; y: number } | null {
  return c.title ? followOffset(view, c, t) : null;
}

export function followOffset(view: ProjectView, c: ClipView, t: number): { x: number; y: number } | null {
  if (!c.follow) return null;
  let target: ClipView | undefined;
  for (const tr of view.tracks) {
    target = tr.clips.find((o) => o.id === c.follow);
    if (target) break;
  }
  const path = target?.maskPath;
  if (!target || !target.mask || !path?.length) return null;
  const start = flicksToSeconds(target.start);
  const end = start + flicksToSeconds(target.duration);
  const clampT = (x: number) => Math.min(end, Math.max(start, x));
  const p0 = maskPathAt(path, sourceSecsAt(view, target, start, clampT(Math.max(flicksToSeconds(c.start), start))))!;
  const p1 = maskPathAt(path, sourceSecsAt(view, target, start, clampT(t)))!;
  const k = (target.transform?.scale ?? 1000) / 1000;
  return { x: (p1.x - p0.x) * k, y: -(p1.y - p0.y) * k };
}

function sourceSecsAt(view: ProjectView, c: ClipView, startSecs: number, t: number): number {
  const s = flicksToSeconds(c.sourceIn) + (t - startSecs) * speedOf(c);
  const media = mediaOf(view, c.media);
  return media ? Math.min(s, Math.max(0, flicksToSeconds(media.duration) - 1e-3)) : s;
}

function keyedTransform(view: ProjectView, c: ClipView, startSecs: number, t: number): Transform | undefined {
  return c.transformKeys?.length ? transformAt(c.transformKeys, c.freeze ? keySecs(c, t) : sourceSecsAt(view, c, startSecs, t)) : c.transform;
}

/** Where the picture is at `t`: keyframes, then a title's own animation. */
function placedAt(view: ProjectView, c: ClipView, startSecs: number, t: number): Transform | undefined {
  const transform = keyedTransform(view, c, startSecs, t);
  const title = c.title;
  if (!title?.animation || title.animation === "none") return transform;
  const len = flicksToSeconds(c.duration);
  return animateTitle(title, transform, t - startSecs, flicksToSeconds(c.start) + len - t, len, view.width / view.height).transform;
}

/**
 * Where the picture is when the shutter opens and closes around `t`, for
 * motion blur; undefined when the clip has none or does not move.
 */
export function motionSpan(view: ProjectView, c: ClipView, startSecs: number, t: number): MotionSpan | undefined {
  if (!c.motionBlur || c.adjustment) return undefined;
  if (!c.transformKeys?.length && (!c.title?.animation || c.title.animation === "none")) return undefined;
  const half = ((c.motionBlur / 1000) * view.fpsDen) / view.fpsNum / 2;
  const from = placedAt(view, c, startSecs, t - half) ?? IDENTITY_TRANSFORM;
  const to = placedAt(view, c, startSecs, t + half) ?? IDENTITY_TRANSFORM;
  const same = (Object.keys(from) as (keyof Transform)[]).every((k) => from[k] === to[k]);
  return same ? undefined : { from, now: placedAt(view, c, startSecs, t) ?? IDENTITY_TRANSFORM, to };
}

/**
 * Timeline time `t` held back to the last step of a stop-motion clip
 * (`stopFps` pictures a second from the clip's start), or `t` itself for a
 * smooth clip.
 */
export function steppedAt(c: Pick<ClipView, "stopFps">, startSecs: number, t: number): number {
  const fps = c.stopFps ?? 0;
  if (fps <= 0) return t;
  return startSecs + Math.floor((t - startSecs) * fps + 1e-6) / fps;
}

function hitFor(view: ProjectView, c: ClipView, startSecs: number, endSecs: number, now: number, opacity: number): LayerHit {
  // Stop motion: the picture, its moves, effects and title animation all
  // hold between steps.
  const t = steppedAt(c, startSecs, now);
  const sourceSecs = sourceSecsAt(view, c, startSecs, t);
  let transform = keyedTransform(view, c, startSecs, t);
  const follow = title0Follow(view, c, t);
  if (follow) transform = { ...(transform ?? IDENTITY_TRANSFORM), x: (transform ?? IDENTITY_TRANSFORM).x + follow.x, y: (transform ?? IDENTITY_TRANSFORM).y + follow.y };
  if (c.effects?.shake && !c.adjustment) transform = shaken(transform ?? IDENTITY_TRANSFORM, c.effects.shake, t - startSecs);
  let title = c.title ?? null;
  if (title && hasTokens(title.text)) title = { ...title, text: fillTokens(title.text, view, startSecs, endSecs, t) };
  if (title && title.animation && title.animation !== "none") {
    const len = flicksToSeconds(c.duration);
    const a = animateTitle(title, transform, t - startSecs, flicksToSeconds(c.start) + len - t, len, view.width / view.height);
    opacity *= a.opacity;
    transform = a.transform;
    title = a.style;
  }
  if (title?.particles && title.particles !== "none") title = { ...title, particlesAt: t - startSecs };
  if (title?.visual && title.visual !== "none") title = { ...title, spectrum: spectrumAt(view, t) };
  if (title?.shape === "progress") title = { ...title, ...progressAt(view, c, t) };
  return {
    clipId: c.id,
    mediaId: c.media,
    sourceSecs,
    clipStartSecs: startSecs,
    clipEndSecs: endSecs,
    speed: speedOf(c),
    ...reversal(view, c),
    ...(c.frameBlend && !c.freeze && !c.stopFps ? { frameBlend: true } : {}),
    ...(c.upscale ? { upscale: true } : {}),
    ...(c.interpolate && !c.freeze && !c.stopFps ? { interpolate: true } : {}),
    ...cutoutOf(view, c),
    opacity,
    blend: c.blend ?? "normal",
    title,
    grade: c.grade,
    transform,
    lut: c.lut ? { id: c.lut, mix: (c.lutMix ?? 1000) / 1000 } : undefined,
    key: c.key,
    lumaKey: c.lumaKey ?? undefined,
    mask: trackedMask(c.mask, c.maskPath, c.freeze ? keySecs(c, t) : sourceSecs),
    frame: c.frame && !c.title ? c.frame : undefined,
    blurFill: c.blurFill && !c.title ? true : undefined,
    flip: c.flip && !c.title ? c.flip : undefined,
    curves: c.curves && !curvesIdentity(c.curves) ? c.curves : undefined,
    qualifier: c.qualifier ?? undefined,
    picture: pictureOf(view, c),
    ...(c.adjustment ? { adjust: true, transform: undefined } : {}),
    effects: effectsAt(c, t),
    ...(c.motionBlur ? { motion: motionSpan(view, c, startSecs, t) } : {}),
  };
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

/** A progress bar clip at `t`: how far through it is, and the chapter markers inside it as fractions. */
export function progressAt(view: Pick<ProjectView, "markers">, c: Pick<ClipView, "start" | "duration">, t: number): { progress: number; progressTicks: number[] } {
  const start = flicksToSeconds(c.start);
  const len = flicksToSeconds(c.duration);
  if (len <= 0) return { progress: 0, progressTicks: [] };
  const ticks = (view.markers ?? []).map((m) => (flicksToSeconds(m.at) - start) / len).filter((f) => f > 0 && f < 1);
  return { progress: Math.min(1, Math.max(0, (t - start) / len)), progressTicks: ticks };
}

/** The matte pack for a clip with its background removed. */
function cutoutOf(view: ProjectView, c: ClipView): { cutout?: string; faces?: FaceHide } {
  if ((!c.cutout && !c.faceBlur) || c.title || c.adjustment) return {};
  const m = mediaOf(view, c.media);
  if (!m || !m.hasVideo || m.still) return {};
  return {
    ...(c.cutout ? { cutout: packName(m.fingerprint, c.cutout, c.cutoutAt) } : {}),
    ...(c.faceBlur ? { faces: { name: facesName(m.fingerprint), amount: c.faceBlur, style: c.faceStyle ?? "" } } : {}),
  };
}
