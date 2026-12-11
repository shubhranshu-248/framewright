import { IDENTITY_TRANSFORM, type ClipView, type Transform } from "@framewright/engine-wasm";
import { levelAt, transformAt } from "../../player/keyframes";
import { TRANSFORM_CONTROLS } from "../edit/TransformEditor";

const SECOND = 705_600_000;

/** A property the curve editor can show: opacity, volume or one transform field. */
export interface CurveProp {
  id: "opacity" | "volume" | keyof Transform;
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
export const TRANSFORM_PROPS: CurveProp[] = TRANSFORM_CONTROLS.map((c) => ({ id: c.key, label: c.label, min: c.min, max: c.max, show: c.show }));

export function isTransformProp(id: CurveProp["id"]): id is keyof Transform {
  return id !== "opacity" && id !== "volume";
}

/** A key of one property: media time (flicks) and value. */
export interface CurveKey {
  at: number;
  value: number;
}

/** The keys of one property on a clip, sorted by media time. */
export function keysOf(clip: ClipView, id: CurveProp["id"]): CurveKey[] {
  if (id === "opacity") return (clip.opacityKeys ?? []).map((k) => ({ at: k.at, value: k.value }));
  if (id === "volume") return (clip.volumeKeys ?? []).map((k) => ({ at: k.at, value: k.value }));
  return (clip.transformKeys ?? []).map((k) => ({ at: k.at, value: k.transform[id] }));
}

/** The property's value at media time `at` (flicks): from its keys, or the clip's fixed value. */
export function valueAt(clip: ClipView, id: CurveProp["id"], at: number): number {
  if (id === "opacity") return clip.opacityKeys?.length ? levelAt(clip.opacityKeys, at / SECOND)! : (clip.opacity ?? 1000);
  if (id === "volume") return clip.volumeKeys?.length ? levelAt(clip.volumeKeys, at / SECOND)! : (clip.volumeMb ?? 0);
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
