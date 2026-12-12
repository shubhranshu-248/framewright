import { IDENTITY_TRANSFORM, type ClipView, type EffectLevel, type KeyEase, type Transform } from "@framewright/engine-wasm";
import { eased } from "../../player/easing";
import { fixedLevel, levelAt, levelKeysOf, transformAt } from "../../player/keyframes";
import { TRANSFORM_CONTROLS } from "../edit/TransformEditor";

const SECOND = 705_600_000;

/** A property the curve editor can show: opacity, volume or one transform field. */
export interface CurveProp {
  id: "opacity" | "volume" | "pan" | EffectLevel | keyof Transform;
  label: string;
  min: number;
  max: number;
  show: (v: number) => string;
}

export const OPACITY_PROP: CurveProp = { id: "opacity", label: "Opacity", min: 0, max: 1000, show: (v) => `${Math.round(v / 10)}%` };
export const VOLUME_PROP: CurveProp = {
  id: "volume",
  label: "Volume",
  min: -6000,
  max: 1200,
  show: (v) => (v <= -6000 ? "-∞ dB" : `${v > 0 ? "+" : ""}${(v / 100).toFixed(1)} dB`),
};
export const PAN_PROP: CurveProp = {
  id: "pan",
  label: "Pan",
  min: -100,
  max: 100,
  show: (v) => (Math.round(v) === 0 ? "C" : `${v < 0 ? "L" : "R"}${Math.abs(Math.round(v))}`),
};
export const TRANSFORM_PROPS: CurveProp[] = TRANSFORM_CONTROLS.map((c) => ({ id: c.key, label: c.label, min: c.min, max: c.max, show: c.show }));

const percent = (v: number) => `${Math.round(v / 10)}%`;

/** The picture effects, as curve properties (thousandths shown as percent). */
export const EFFECT_PROPS: CurveProp[] = [
  { id: "blur", label: "Blur", min: 0, max: 1000, show: percent },
  { id: "sharpen", label: "Sharpen", min: 0, max: 1000, show: percent },
  { id: "vignette", label: "Vignette", min: 0, max: 1000, show: percent },
  { id: "glow", label: "Glow", min: 0, max: 1000, show: percent },
  { id: "grain", label: "Grain", min: 0, max: 1000, show: percent },
];

const LEVEL_IDS = new Set<string>(["opacity", "volume", "pan", ...EFFECT_PROPS.map((p) => p.id)]);

export function isTransformProp(id: CurveProp["id"]): id is keyof Transform {
  return !LEVEL_IDS.has(id);
}

/** A key of one property: media time (flicks) and value. */
export interface CurveKey {
  at: number;
  value: number;
  /** How the value moves on to the next key. */
  ease?: KeyEase;
}

/** The keys of one property on a clip, sorted by media time. */
export function keysOf(clip: ClipView, id: CurveProp["id"]): CurveKey[] {
  if (!isTransformProp(id)) return levelKeysOf(clip, id).map((k) => ({ at: k.at, value: k.value, ease: k.ease ?? "linear" }));
  return (clip.transformKeys ?? []).map((k) => ({ at: k.at, value: k.transform[id], ease: k.ease ?? "linear" }));
}

/** The property's value at media time `at` (flicks): from its keys, or the clip's fixed value. */
export function valueAt(clip: ClipView, id: CurveProp["id"], at: number): number {
  if (!isTransformProp(id)) {
    const keys = levelKeysOf(clip, id);
    return keys.length ? levelAt(keys, at / SECOND)! : fixedLevel(clip, id);
  }
  const keys = clip.transformKeys ?? [];
  return (keys.length ? transformAt(keys, at / SECOND)! : (clip.transform ?? IDENTITY_TRANSFORM))[id];
}

/** Where the graph sits in its canvas, and the conversions both ways. */
export interface Frame {
  width: number;
  height: number;
  pad: number;
  /** Timeline seconds at the left and right edges. */
  t0: number;
  t1: number;
  min: number;
  max: number;
}

export const xOf = (f: Frame, t: number) => f.pad + ((t - f.t0) / Math.max(1e-9, f.t1 - f.t0)) * (f.width - 2 * f.pad);
export const tOf = (f: Frame, x: number) => f.t0 + ((x - f.pad) / Math.max(1, f.width - 2 * f.pad)) * (f.t1 - f.t0);
export const yOf = (f: Frame, v: number) => f.height - f.pad - ((v - f.min) / Math.max(1e-9, f.max - f.min)) * (f.height - 2 * f.pad);
export const vOf = (f: Frame, y: number) => f.min + ((f.height - f.pad - y) / Math.max(1, f.height - 2 * f.pad)) * (f.max - f.min);

/** The value range to draw: the property's usual range, widened to fit every key. */
export function rangeFor(prop: CurveProp, keys: readonly CurveKey[], fixed: number): [number, number] {
  let lo = prop.min;
  let hi = prop.max;
  for (const v of [fixed, ...keys.map((k) => k.value)]) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return [lo, hi];
}

/** Snap a timeline time to the nearest frame. */
export function snapToFrame(t: number, fps: number): number {
  return Math.round(t * fps) / fps;
}

/**
 * Points along the curve between two drawn keys, following the earlier key's
 * easing: `steps` segments, plus the corner a hold makes.
 */
export function easedSegment(
  a: { t: number; value: number; ease?: KeyEase },
  b: { t: number; value: number },
  steps: number,
  overshoot: boolean,
): [number, number][] {
  if (a.ease === "hold") return [[a.t, a.value], [b.t, a.value], [b.t, b.value]];
  if (!a.ease || a.ease === "linear") return [[a.t, a.value], [b.t, b.value]];
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const e = overshoot ? eased(a.ease, f) : Math.min(1, eased(a.ease, f));
    out.push([a.t + (b.t - a.t) * f, a.value + (b.value - a.value) * e]);
  }
  return out;
}
