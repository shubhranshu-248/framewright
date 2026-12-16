import { isStill } from "./still-images";
import type { BlendMode, ChromaKey, ClipCurves, ClipEffects, ClipFrame, ClipMask, ClipQualifier, Grade, LumaKey, Transform } from "@framewright/engine-wasm";
import { bakeLook } from "../color/curves";
import { lutFor } from "./luts";
import type { MotionSpan } from "./resolve";

/**
 * Program viewer compositor (P3-03). Each layer is uploaded once per frame
 * (copyExternalImageToTexture, ADR-003 option C, as measured in P1) and
 * blended over the layers below it in linear light in rgba16float, then
 * encoded back to sRGB for the screen. Where WebGPU is missing, a 2D
 * canvas does the same blends in display space (slower, close enough for
 * preview); export always uses the GPU path.
 */
export interface Layer {
  image: HTMLCanvasElement | OffscreenCanvas;
  /** 0..1 */
  opacity: number;
  blend: BlendMode;
  /** Colour correction before blending; omitted or neutral changes nothing. */
  grade?: Grade | undefined;
  /** Position, size, rotation and crop; omitted or identity fills the frame as before. */
  transform?: Transform | undefined;
  /** A 3D LUT applied after the grade (GPU path only), and how much of it 0..1. */
  lut?: { id: string; mix: number } | undefined;
  /** Green/blue screen removal (GPU path only). */
  key?: ChromaKey | undefined;
  /** Luma key (GPU path only). */
  lumaKey?: LumaKey | undefined;
  /** Blur, sharpen, vignette (GPU path only). */
  effects?: ClipEffects | undefined;
  /** Shape mask over the picture (GPU path only). */
  mask?: ClipMask | undefined;
  /** Rounded corners, border and drop shadow (GPU path only). */
  frame?: ClipFrame | undefined;
  /** Fill the frame around the picture with a blurred copy of it (GPU path only). */
  blurFill?: boolean | undefined;
  /** Mirror the picture: 1 left to right, 2 upside down, 3 both (GPU path only). */
  flip?: number | undefined;
  /** Tone curves, baked with the LUT into one 3D LUT (GPU path only). */
  curves?: ClipCurves | undefined;
  /** HSL qualifier, baked into the same LUT (GPU path only). */
  qualifier?: ClipQualifier | undefined;
  /** Show the qualifier's selection instead of the look (viewer only). */
  highlight?: boolean | undefined;
  /**
   * An adjustment layer: `image` is ignored and the picture built so far
   * (every layer below) is graded, looked and masked in its place (GPU
   * path only; the 2D path skips it).
   */
  adjust?: boolean | undefined;
  /** Media time of the frame, seconds: moves the grain from frame to frame. */
  time?: number | undefined;
  /** Motion blur: where the picture is when the shutter opens and closes. */
  motion?: MotionSpan | undefined;
}

/**
 * Mask values as the shader takes them: centre x, y and half width, height
 * (picture fractions), then on, ellipse, feather (fraction of the width)
 * and invert.
 */
/**
 * One layer's whole uniform block (LAYER_BYTES) in the layout the blend shader
 * reads, so each layer takes a single GPU write.
 */
export function layerUniform(layer: Pick<Layer, "opacity" | "blend" | "adjust" | "grade" | "transform" | "key" | "effects" | "mask" | "lumaKey" | "time" | "motion" | "frame" | "blurFill" | "flip">, lutMix: number, lutWidth: number): ArrayBuffer {
  const buf = new ArrayBuffer(LAYER_BYTES);
  const f = new Float32Array(buf);
  const u = new Uint32Array(buf);
  f[0] = layer.opacity;
  u[1] = BLEND_ID[layer.blend];
  u[2] = layer.adjust ? 1 : 0;
  f.set(gradeUniform(layer.grade), 16 / 4);
  f.set(transformUniform(layer.adjust ? undefined : layer.transform), 48 / 4);
  f.set([lutMix, lutWidth, 0, 0], 80 / 4);
  f.set(keyUniform(layer.key), 96 / 4);
  f.set(effectsUniform(layer.effects), 128 / 4);
  f.set(maskUniform(layer.mask), 144 / 4);
  f.set(lumaKeyUniform(layer.lumaKey), 176 / 4);
  f.set(grainUniform(layer.effects, layer.time), 192 / 4);
  f.set(wheelUniform(layer.grade), 208 / 4);
  const motion = layer.adjust ? undefined : motionUniform(layer.motion);
  if (motion) {
    u[3] = 1;
    f.set(motion, 272 / 4);
  }
  // fx3.x = RGB split, as a fraction of the picture width.
  f[336 / 4] = ((layer.effects?.rgbSplit ?? 0) / 1000) * 0.015;
  // fx3.y = posterize: levels per channel (0 = off).
  f[340 / 4] = posterLevels(layer.effects?.posterize ?? 0);
  // fx3.z = VHS look amount (0..1).
  f[344 / 4] = (layer.effects?.vhs ?? 0) / 1000;
  // fx3.w = kaleidoscope: number of wedges (0 = off).
  f[348 / 4] = kaleidoWedges(layer.effects?.kaleidoscope ?? 0);
  // fx4.x = tilt-shift (miniature) amount (0..1).
  f[352 / 4] = (layer.effects?.tiltShift ?? 0) / 1000;
  // fx4.y = lens bulge amount (0..1).
  f[356 / 4] = (layer.effects?.bulge ?? 0) / 1000;
  // fx4.z = glitch amount (0..1); it moves with the grain seed.
  f[360 / 4] = (layer.effects?.glitch ?? 0) / 1000;
  // fx4.w = halftone dot cell size, as a fraction of the picture height (0 = off).
  f[364 / 4] = halftoneCell(layer.effects?.halftone ?? 0);
  // fx5.x = zoom blur: how far (as a fraction of the distance to the middle) the streaks reach.
  f[368 / 4] = zoomBlurReach(layer.effects?.zoomBlur ?? 0);
  // fx5.y = cartoon amount (0..1).
  f[372 / 4] = (layer.effects?.cartoon ?? 0) / 1000;
  // fx5.z = pixelate block size, as a fraction of the picture height (0 = off).
  f[376 / 4] = pixelBlock(layer.effects?.pixelate ?? 0);
  // fx5.w = sketch amount (0..1). fx5 is now full: the next effect needs a larger block.
  f[380 / 4] = (layer.effects?.sketch ?? 0) / 1000;
  // fx6.x = ripple amount (0..1), fx6.y = its phase: the media time, so waves move as it plays.
  f[384 / 4] = (layer.effects?.ripple ?? 0) / 1000;
  f[388 / 4] = (layer.time ?? 0) % 1000;
  // fx6.z = neon edges amount (0..1).
  f[392 / 4] = (layer.effects?.neonEdges ?? 0) / 1000;
  // fx6.w = swirl: the turn at the middle, radians (0 = off). fx6 is now full.
  f[396 / 4] = swirlTurn(layer.effects?.swirl ?? 0);
  // fx7.x = outline width, as a fraction of the picture height (0 = off).
  f[400 / 4] = outlineWidth(layer.effects?.outline ?? 0);
  // fx7.y = drop shadow strength (0..1).
  f[404 / 4] = (layer.effects?.dropShadow ?? 0) / 1000;
  // fx7.z = flip: 1 left to right, 2 upside down, 3 both.
  f[408 / 4] = (layer.flip ?? 0) & 3;
  // fx7.w = lens flare strength (0..1). fx7 is now full: the next lane needs LAYER_BYTES 432.
  f[412 / 4] = (layer.effects?.lensFlare ?? 0) / 1000;
  if (!layer.adjust) {
    f.set(frameUniform(layer.frame), 304 / 4);
    if (layer.blurFill) f[332 / 4] = 1;
  }
  return buf;
}

export const LAYER_BYTES = 416;

/**
 * A frame as the shader takes it: corner roundness, border width (both
 * fractions of the shorter picture side's half and whole), shadow 0..1, on;
 * then the border colour (display RGB 0..1).
 */
export function frameUniform(fr: ClipFrame | undefined): Float32Array {
  const out = new Float32Array(8);
  if (!fr || (fr.radius <= 0 && fr.border <= 0 && fr.shadow <= 0)) return out;
  const hex = /^#?([0-9a-f]{6})$/i.exec(fr.borderColor)?.[1] ?? "ffffff";
  const n = parseInt(hex, 16);
  out.set([fr.radius / 1000, fr.border / 1000, fr.shadow / 1000, 1, ((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 0]);
  return out;
}

/**
 * Motion blur as the shader takes it: for the shutter opening, then closing,
 * the change from the frame's own placement in x, y (frame fractions), scale
 * (as a ratio) and rotation (radians). Undefined when nothing moves.
 */
/** Wedges for kaleidoscope `amount` (0..1000): 0 is off, then an even count from 4 up to 12. */
export function kaleidoWedges(amount: number): number {
  if (amount <= 0) return 0;
  return 2 * Math.round(2 + (4 * Math.min(1000, amount)) / 1000);
}

/**
 * Where the kaleidoscope samples for picture point (x, y) (fractions), with
 * `wedges` mirrored slices and the picture `aspect` (width / height). Keep in
 * step with kaleido() in the shader.
 */
export function kaleidoAt(x: number, y: number, wedges: number, aspect: number): [number, number] {
  const dx = (x - 0.5) * aspect;
  const dy = y - 0.5;
  const r = Math.hypot(dx, dy);
  const w = (2 * Math.PI) / wedges;
  let a = Math.atan2(dy, dx) + Math.PI / 2 + w / 2;
  a = a - w * Math.floor(a / w);
  a = Math.abs(a - w / 2) - Math.PI / 2;
  return [0.5 + (r * Math.cos(a)) / aspect, 0.5 + r * Math.sin(a)];
}

/** How far tilt-shift blurs at picture height `y` (0 top..1 bottom), as a fraction of the width, for `amount` 0..1000. Keep in step with tilt_shift() in the shader. */
export function tiltBlurAt(amount: number, y: number): number {
  const e = Math.min(1, Math.max(0, (Math.abs(y - 0.5) - 0.08) / 0.34));
  return (amount / 1000) * 0.014 * e * e * (3 - 2 * e);
}

/**
 * Where lens bulge `amount` (0..1000) samples for picture point (x, y)
 * (fractions) in a picture `aspect` wide. Keep in step with bulge() in the
 * shader.
 */
export function bulgeAt(x: number, y: number, amount: number, aspect: number): [number, number] {
  const dx = (x - 0.5) * aspect;
  const dy = y - 0.5;
  const rmax = 0.5 * Math.hypot(aspect, 1);
  const q = Math.min(1, Math.hypot(dx, dy) / rmax);
  const f = 1 - 0.55 * (amount / 1000) * (1 - q * q);
  return [0.5 + (dx * f) / aspect, 0.5 + dy * f];
}

/** PCG hash of a whole number to 0..1. Keep in step with pcg01() in the shader. */
export function glitchHash(x: number): number {
  const st = (Math.imul(x >>> 0, 747796405) + 2891336453) >>> 0;
  const w = Math.imul(((st >>> ((st >>> 28) + 4)) ^ st) >>> 0, 277803737) >>> 0;
  return (((w >>> 22) ^ w) >>> 0) / 4294967295;
}

/**
 * How far glitch `amount` (0..1000) shifts picture height `y` sideways
 * (fraction of the width) on the frame with grain `seed`; 0 off the torn
 * bands. Keep in step with glitch_tear() in the shader.
 */
export function glitchTearAt(amount: number, y: number, seed: number): number {
  const a = amount / 1000;
  if (a <= 0) return 0;
  const frame = Math.floor(seed / 0.618 + 0.5);
  if (glitchHash(frame * 4) > 0.25 + 0.6 * a) return 0;
  const band = Math.floor(y * (6 + 18 * glitchHash(frame * 4 + 1)));
  if (glitchHash(frame * 131 + band * 7 + 2) > 0.35 * a + 0.1) return 0;
  return (glitchHash(frame * 131 + band * 7 + 3) - 0.5) * 0.2 * a;
}

/** Sketch: paper brightness for edge strength `edge` and picture brightness `y` (0..1). Keep in step with sketch(). */
export function sketchTone(edge: number, y: number): number {
  const t = Math.min(1, Math.max(0, (edge - 0.05) / (0.4 - 0.05)));
  const e = t * t * (3 - 2 * t);
  return Math.min(1, Math.max(0, 1 - 0.85 * e - 0.25 * (1 - y)));
}

/** Cartoon: how dark the ink line is for a luminance edge of strength `mag`. Keep in step with cartoon(). */
export function cartoonInk(mag: number): number {
  const t = Math.min(1, Math.max(0, (mag - 0.12) / (0.35 - 0.12)));
  return t * t * (3 - 2 * t);
}

/** Cartoon: a 0..1 channel snapped to one of CARTOON_LEVELS flat tones. */
export const CARTOON_LEVELS = 5;
export function cartoonTone(v: number): number {
  const n = CARTOON_LEVELS - 1;
  return Math.round(Math.min(1, Math.max(0, v)) * n) / n;
}

/** Pixelate block for `amount` (0..1000), as a fraction of picture height: 0 is off. Keep in step with pixelate(). */
export function pixelBlock(amount: number): number {
  if (amount <= 0) return 0;
  return 0.005 + 0.095 * Math.min(1, amount / 1000);
}

/**
 * How far ripple `amount` (0..1) moves the sample point at picture point
 * (x, y) at time `phase` seconds, as fractions of the picture. Keep in step
 * with ripple() in the shader.
 */
export function rippleShift(amount: number, x: number, y: number, phase: number): [number, number] {
  return [
    amount * (0.006 * Math.sin(y * 26 + phase * 4) + 0.003 * Math.sin(y * 63 + phase * 7.3)),
    amount * 0.004 * Math.sin(x * 21 + phase * 3.1),
  ];
}

/** Outline width for `amount` (0..1000), as a fraction of picture height: 0 is off. */
export function outlineWidth(amount: number): number {
  if (amount <= 0) return 0;
  return 0.002 + 0.028 * Math.min(1, amount / 1000);
}

/**
 * A pixel with alpha `a` and colour `rgb` (straight, 0..1) after an outline
 * whose nearby alpha peaks at `near`: white fills in where the picture is
 * see-through but close to something solid. Keep in step with outline().
 */
export function outlined(rgb: readonly [number, number, number], a: number, near: number): { rgb: [number, number, number]; a: number } {
  const stroke = Math.min(1, Math.max(0, (near - a) * 1.5));
  const na = a + stroke * (1 - a);
  if (na <= 1e-6) return { rgb: [rgb[0], rgb[1], rgb[2]], a: 0 };
  const w = stroke * (1 - a);
  return { rgb: [(rgb[0] * a + w) / na, (rgb[1] * a + w) / na, (rgb[2] * a + w) / na], a: na };
}

/** How far a drop shadow falls (down and right), as a fraction of picture height. */
export const SHADOW_OFFSET = 0.025;

/** Where the lens flare's light sits at media time `phase` (fractions of the picture): top left, drifting a little. */
export function flareSource(phase: number): [number, number] {
  return [0.22 + 0.04 * Math.sin(phase * 0.35), 0.18 + 0.02 * Math.cos(phase * 0.27)];
}

/**
 * Light the lens flare adds at (u, v) of a picture `aspect` wide, strength
 * `k` (0..1): a warm core and halo at the source, a thin sideways streak
 * through it, and three tinted ghosts on the line through the middle.
 * Keep in step with lens_flare().
 */
export function flareAt(u: number, v: number, aspect: number, k: number, phase: number): [number, number, number] {
  const [lx, ly] = flareSource(phase);
  const dx = (u - lx) * aspect;
  const dy = v - ly;
  const r2 = dx * dx + dy * dy;
  const core = Math.exp(-r2 / 0.003) * 1.1 + Math.exp(-r2 / 0.04) * 0.3;
  const streak = Math.exp(-Math.abs(dy) / 0.005) * Math.exp(-Math.abs(dx) / 0.45) * 0.45;
  const out: [number, number, number] = [core + streak, (core + streak) * 0.82, (core + streak) * 0.58];
  for (const [t, rad, tint] of GHOSTS) {
    const gx = (u - (lx + (0.5 - lx) * t)) * aspect;
    const gy = v - (ly + (0.5 - ly) * t);
    const d = Math.sqrt(gx * gx + gy * gy);
    const w = smooth(rad, rad * 0.55, d) * 0.16;
    out[0] += tint[0] * w;
    out[1] += tint[1] * w;
    out[2] += tint[2] * w;
  }
  return [out[0] * k, out[1] * k, out[2] * k];
}

const GHOSTS: readonly [number, number, readonly [number, number, number]][] = [
  [1.45, 0.045, [0.6, 1, 0.7]],
  [1.9, 0.03, [1, 0.6, 0.9]],
  [2.45, 0.085, [0.5, 0.75, 1]],
];

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * A pixel with alpha `a` and colour `rgb` (straight) over a drop shadow of
 * strength `k` whose softened alpha here is `near`: the shadow shows only
 * where the picture is see-through. Keep in step with drop_shadow().
 */
export function shadowed(rgb: readonly [number, number, number], a: number, near: number, k: number): { rgb: [number, number, number]; a: number } {
  const sa = near * 0.75 * k * (1 - a);
  const na = a + sa;
  if (na <= 1e-6) return { rgb: [rgb[0], rgb[1], rgb[2]], a: 0 };
  return { rgb: [(rgb[0] * a) / na, (rgb[1] * a) / na, (rgb[2] * a) / na], a: na };
}

/** Swirl: the turn at the very middle, in radians, for `amount` (0..1000). */
export function swirlTurn(amount: number): number {
  return Math.min(1, Math.max(0, amount / 1000)) * 2 * Math.PI;
}

/**
 * Where swirl turn `turn` samples for picture point (x, y), on a picture
 * `aspect` wide: points turn round the middle, the most at the centre and
 * none from 0.45 of the height out. Keep in step with swirl() in the shader.
 */
export function swirlAt(turn: number, x: number, y: number, aspect: number): [number, number] {
  const dx = (x - 0.5) * aspect;
  const dy = y - 0.5;
  const r = Math.hypot(dx, dy);
  const k = Math.max(0, 1 - r / 0.45);
  const a = turn * k * k;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [0.5 + (c * dx - s * dy) / aspect, 0.5 + s * dx + c * dy];
}

/** Neon edges: how brightly an edge of strength `edge` glows (0..1). Keep in step with neon_edges(). */
export function neonGlow(edge: number): number {
  const t = Math.min(1, Math.max(0, (edge - 0.08) / (0.45 - 0.08)));
  return t * t * (3 - 2 * t);
}

/** Zoom blur reach for `amount` (0..1000): the share of the way to the middle each pixel streaks. */
export function zoomBlurReach(amount: number): number {
  return Math.min(1, Math.max(0, amount / 1000)) * 0.25;
}

/** Halftone cell for `amount` (0..1000), as a fraction of picture height: 0 is off. */
export function halftoneCell(amount: number): number {
  if (amount <= 0) return 0;
  return 0.004 + 0.018 * Math.min(1, amount / 1000);
}

/**
 * How much of a halftone cell is inked at distance `d` (in cells) from its
 * centre, for a channel at `level` (0..1, 1 = no ink). Keep in step with
 * halftone_ink() in the shader (which smooths the edge over a pixel).
 */
export function halftoneInk(level: number, d: number): number {
  const r = Math.sqrt(Math.max(0, 1 - level)) * 0.7071;
  return d < r ? 1 : 0;
}

/** Levels per channel for posterize `amount` (0..1000): 0 is off, then 24 down to 3. */
export function posterLevels(amount: number): number {
  if (amount <= 0) return 0;
  return Math.round(24 - (21 * Math.min(1000, amount)) / 1000);
}

export function motionUniform(m: MotionSpan | undefined): Float32Array | undefined {
  if (!m) return undefined;
  const now = transformUniform(m.now);
  const delta = (t: Transform) => {
    const u = transformUniform(t);
    return [u[0]! - now[0]!, u[1]! - now[1]!, now[2]! > 0 ? u[2]! / now[2]! : 1, u[3]! - now[3]!];
  };
  return new Float32Array([...delta(m.from), ...delta(m.to)]);
}

/** Mask shapes in the order the shader numbers them (m1.y). */
export const MASK_SHAPES = ["rect", "ellipse", "diamond", "heart"] as const;

/**
 * Signed distance (box units: the mask's half width and height are 1, y up)
 * from point (x, y) to a heart whose tip is at y = -1 and lobes reach y = 1.
 * Keep in step with heart_sd() in the shader.
 */
export function heartDistance(x: number, y: number): number {
  const px = Math.abs(x) * 0.6;
  const py = y * 0.55 + 0.55;
  let d: number;
  if (px + py > 1) d = Math.hypot(px - 0.25, py - 0.75) - 0.35355;
  else {
    const m = 0.5 * Math.max(px + py, 0);
    d = Math.sqrt(Math.min(px * px + (py - 1) ** 2, (px - m) ** 2 + (py - m) ** 2)) * Math.sign(px - py);
  }
  return d / 0.55;
}

export function maskUniform(m: ClipMask | undefined): Float32Array {
  if (!m) return new Float32Array(8);
  return new Float32Array([m.x / 1000, m.y / 1000, m.width / 2000, m.height / 2000, 1, MASK_SHAPES.indexOf(m.shape), m.feather / 1000, m.invert ? 1 : 0]);
}

/**
 * How much of the picture a mask keeps at picture point `uv` (0..1, y down)
 * of a picture `aspect` (height / width): 1 well inside, 0 outside, a ramp
 * over the feather inside the edge. The CPU twin of mask() in the shader.
 */
export function maskAt(uv: readonly [number, number], m: ClipMask, aspect: number): number {
  const u = maskUniform(m);
  const [cx, cy, hw, hh, , shape, feather, invert] = u as unknown as number[];
  const dx = Math.abs(uv[0] - cx!);
  const dy = Math.abs(uv[1] - cy!) * aspect;
  const hy = hh! * aspect;
  let sd: number;
  if (shape === 3) {
    sd = heartDistance(dx / hw!, (-(uv[1] - cy!) * aspect) / hy) * Math.min(hw!, hy);
  } else if (shape === 2) {
    sd = (dx / hw! + dy / hy - 1) * Math.min(hw!, hy) * Math.SQRT1_2;
  } else if (shape === 1) {
    sd = (Math.hypot(dx / hw!, dy / hy) - 1) * Math.min(hw!, hy);
  } else {
    const qx = dx - hw!;
    const qy = dy - hy;
    sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
  }
  const a = feather! > 0 ? Math.min(1, Math.max(0, -sd / feather!)) : sd <= 0 ? 1 : 0;
  return invert ? 1 - a : a;
}

/**
 * Effect values as the shader takes them: blur radius as a fraction of the
 * picture's width, sharpen amount, vignette amount.
 */
export function effectsUniform(fx: ClipEffects | undefined): Float32Array {
  if (!fx) return new Float32Array(4);
  return new Float32Array([(fx.blur / 1000) * 0.02, (fx.sharpen / 1000) * 2, fx.vignette / 1000, (fx.glow ?? 0) / 1000]);
}

/** Grain amount, a seed that changes every frame (from the media time), denoise and skin smoothing amounts. */
/** How skin-like a colour (display RGB, 0..1) is, 0..1. Keep in step with skin() in the shader. */
export function skinWeight([r, g, b]: readonly [number, number, number]): number {
  const ss = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const cb = (b - y) / 1.8556;
  const cr = (r - y) / 1.5748;
  const inHue = ss(0, 0.03, cr) * ss(0, 0.02, -cb) * (1 - ss(0.08, 0.16, -cb));
  const inSat = ss(0.015, 0.04, cr) * (1 - ss(0.16, 0.24, cr));
  return inHue * inSat * ss(0.08, 0.2, y);
}

export function grainUniform(fx: ClipEffects | undefined, time: number | undefined): Float32Array {
  const amount = (fx?.grain ?? 0) / 1000;
  // The seed also moves the VHS look's rolling lines and tape noise.
  return new Float32Array([amount, amount > 0 || (fx?.vhs ?? 0) > 0 || (fx?.glitch ?? 0) > 0 ? ((Math.round((time ?? 0) * 120) % 997) + 1) * 0.618 : 0, (fx?.denoise ?? 0) / 1000, (fx?.smoothSkin ?? 0) / 1000]);
}

/**
 * How much glow a pixel gives off from its brightest channel (display
 * values), so saturated lights glow too: nothing below 0.55, all of it at
 * full. Keep in step with the shader.
 */
export function glowWeight(bright: number): number {
  return Math.min(1, Math.max(0, (bright - 0.55) / 0.45)) ** 2;
}

/** How much a vignette keeps at picture point `uv` (0..1): 1 in the middle, less towards the corners. */
export function vignetteAt(uv: readonly [number, number], amount: number): number {
  const d = Math.hypot(uv[0] - 0.5, uv[1] - 0.5) / Math.SQRT1_2;
  const t = Math.min(1, Math.max(0, (d - 0.35) / 0.65));
  return 1 - amount * t * t * (3 - 2 * t);
}

/** Chroma distance (Cb, Cr) per 1000 of tolerance or softness. */
const KEY_SCALE = 0.6 / 1000;

/** BT.709 chroma of a display-coded RGB value. */
function cbcr(c: readonly number[]): [number, number] {
  const y = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  return [(c[2]! - y) / 1.8556, (c[0]! - y) / 1.5748];
}

/**
 * Keyer values as the shader takes them: key colour (display RGB 0..1) and
 * on (1/0), then tolerance, softness (chroma distance) and spill (0..1).
 */
export function keyUniform(k: ChromaKey | undefined): Float32Array {
  if (!k) return new Float32Array(8);
  const rgb = [(k.color >> 16) & 255, (k.color >> 8) & 255, k.color & 255].map((v) => v / 255);
  return new Float32Array([...rgb, 1, k.tolerance * KEY_SCALE, k.softness * KEY_SCALE, k.spill / 1000, 0]);
}

/**
 * The keyer on one display-coded RGB value: the colour after spill removal
 * and how opaque it stays (0 = fully keyed out). The CPU twin of key() in
 * the shader.
 */
export function keyPixel(rgb: readonly [number, number, number], k: ChromaKey): { rgb: [number, number, number]; alpha: number } {
  const u = keyUniform(k);
  const kc = cbcr([u[0]!, u[1]!, u[2]!]);
  const pc = cbcr(rgb);
  const d = Math.hypot(pc[0] - kc[0], pc[1] - kc[1]);
  const alpha = Math.min(1, Math.max(0, (d - u[4]!) / Math.max(u[5]!, 1e-4)));
  const len = Math.hypot(kc[0], kc[1]);
  const dir = len > 1e-6 ? [kc[0] / len, kc[1] / len] : [0, 0];
  const along = Math.max(0, pc[0] * dir[0]! + pc[1] * dir[1]!) * u[6]!;
  const cb = pc[0] - along * dir[0]!;
  const cr = pc[1] - along * dir[1]!;
  const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const out: [number, number, number] = [y + 1.5748 * cr, y - (0.2126 * 1.5748 * cr + 0.0722 * 1.8556 * cb) / 0.7152, y + 1.8556 * cb];
  return { rgb: out.map((v) => Math.min(1, Math.max(0, v))) as [number, number, number], alpha };
}

/** Luma key values as the shader takes them: low, high, softness (0..1), on. */
export function lumaKeyUniform(k: LumaKey | undefined): Float32Array {
  return k ? new Float32Array([k.low / 1000, k.high / 1000, k.softness / 1000, 1]) : new Float32Array(4);
}

/** How opaque a display-coded colour stays under a luma key. The CPU twin of the shader's lk step. */
export function lumaKeyAlpha(rgb: readonly [number, number, number], k: LumaKey): number {
  const [lo, hi, soft] = lumaKeyUniform(k);
  const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const s = Math.max(soft!, 1e-4);
  const c = (v: number) => Math.min(1, Math.max(0, v));
  const below = lo! <= 0 ? 1 : c((y - lo!) / s + 0.5);
  const above = hi! >= 1 ? 1 : c((hi! - y) / s + 0.5);
  return below * above;
}

/**
 * Transform values as the shader takes them: x and y in frame fractions (y
 * up), scale, rotation in radians (anticlockwise), then crop left, right,
 * top, bottom as fractions of the picture.
 */
export function transformUniform(t: Transform | undefined): Float32Array {
  if (!t) return new Float32Array([0, 0, 1, 0, 0, 0, 0, 0]);
  return new Float32Array([
    t.x / 1000,
    t.y / 1000,
    t.scale / 1000,
    ((t.rotation / 10) * Math.PI) / 180,
    t.cropLeft / 1000,
    t.cropRight / 1000,
    t.cropTop / 1000,
    t.cropBottom / 1000,
  ]);
}

/**
 * Where output point `uv` (0..1, y down) samples the layer picture, or null
 * where the picture is cropped away or does not reach. The CPU twin of
 * src_uv() in the shader, for tests and hit-testing.
 */
export function sourceUv(uv: readonly [number, number], t: Transform | undefined, size: readonly [number, number]): [number, number] | null {
  const [x, y, scale, rot, l, r, top, b] = transformUniform(t) as unknown as number[];
  const qx = (uv[0] - 0.5 - x!) * size[0];
  const qy = (uv[1] - 0.5 + y!) * size[1];
  const c = Math.cos(rot!);
  const sn = Math.sin(rot!);
  const u = (c * qx - sn * qy) / scale! / size[0] + 0.5;
  const v = (sn * qx + c * qy) / scale! / size[1] + 0.5;
  return u >= l! && u <= 1 - r! && v >= top! && v <= 1 - b! ? [u, v] : null;
}

/**
 * Grade values as the shader takes them: exposure (stops), contrast,
 * saturation, temperature, tint, lift, gamma, gain, all as plain numbers.
 */
export function gradeUniform(g: Grade | undefined): Float32Array {
  if (!g) return new Float32Array([0, 1, 1, 0, 0, 0, 1, 1]);
  return new Float32Array([g.exposure, g.contrast, g.saturation, g.temperature, g.tint, g.lift, g.gamma, g.gain].map((v) => v / 1000));
}

/** A colour-wheel puck (thousandths) as a per-channel push that sums to zero: red at 0 degrees, green at 120, blue at 240. */
export function wheelDir(x: number, y: number): [number, number, number] {
  const a = x / 1000;
  const b = (y / 1000) * (Math.sqrt(3) / 2);
  return [a, -a / 2 + b, -a / 2 - b];
}

/**
 * Lift, gain, gamma and offset as per-channel vectors (masters and colour
 * wheels folded together), four vec4s the shader reads as w0..w3.
 */
export function wheelUniform(g: Grade | undefined): Float32Array {
  const n = g ?? null;
  const lift = n ? n.lift / 1000 : 0;
  const gain = n ? n.gain / 1000 : 1;
  const gamma = n ? n.gamma / 1000 : 1;
  const offset = n ? (n.offset ?? 0) / 1000 : 0;
  const dl = n ? wheelDir(n.liftX ?? 0, n.liftY ?? 0) : [0, 0, 0];
  const dg = n ? wheelDir(n.gainX ?? 0, n.gainY ?? 0) : [0, 0, 0];
  const dm = n ? wheelDir(n.gammaX ?? 0, n.gammaY ?? 0) : [0, 0, 0];
  const dof = n ? wheelDir(n.offsetX ?? 0, n.offsetY ?? 0) : [0, 0, 0];
  const out = new Float32Array(16);
  for (let i = 0; i < 3; i++) {
    out[i] = lift + 0.25 * dl[i]!;
    out[4 + i] = gain * (1 + 0.5 * dg[i]!);
    out[8 + i] = gamma * (1 + 0.5 * dm[i]!);
    out[12 + i] = offset + 0.1 * dof[i]!;
  }
  return out;
}

/**
 * The same correction on one linear-light RGB value, on the CPU. Used by
 * tests to pin down the maths the shader implements.
 */
export function gradeLinear(rgb: readonly [number, number, number], g: Grade): [number, number, number] {
  const [exposure, contrast, saturation, temperature, tint] = gradeUniform(g) as unknown as number[];
  const w = wheelUniform(g);
  const k = 2 ** exposure!;
  const wb = [1 + 0.25 * temperature!, 1 - 0.25 * tint!, 1 - 0.25 * temperature!];
  let c = rgb.map((v, i) => Math.max(0, v * k * wb[i]!));
  c = c.map((v) => 0.18 * Math.max(v / 0.18, 1e-6) ** contrast!);
  c = c.map((v, i) => v * w[4 + i]! + w[i]! * (1 - v));
  c = c.map((v, i) => Math.max(v, 0) ** (1 / w[8 + i]!));
  c = c.map((v, i) => v + w[12 + i]!);
  const l = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  c = c.map((v) => Math.max(0, l + (v - l) * saturation!));
  return [c[0]!, c[1]!, c[2]!];
}

export interface Compositor {
  readonly kind: "webgpu" | "2d";
  render(layers: readonly Layer[]): void;
  dispose(): void;
}

/** A 0..1 value as an IEEE half float (enough precision for LUT entries). */
export function toHalf(v: number): number {
  if (v <= 0) return 0;
  if (v >= 65504) return 0x7bff;
  const e = Math.floor(Math.log2(v));
  if (e < -14) return Math.round(v / 2 ** -24); // subnormal
  const m = Math.round((v / 2 ** e - 1) * 1024);
  return m === 1024 ? ((e + 16) << 10) : ((e + 15) << 10) | m;
}

const BLEND_ID: Record<BlendMode, number> = { normal: 0, screen: 1, multiply: 2, add: 3 };

const SHADER = /* wgsl */ `
struct Params { opacity: f32, mode: u32, _a: u32, _b: u32, g0: vec4f, g1: vec4f, t0: vec4f, t1: vec4f, lut: vec4f, k0: vec4f, k1: vec4f, fx: vec4f, m0: vec4f, m1: vec4f, lk: vec4f, fx2: vec4f, w0: vec4f, w1: vec4f, w2: vec4f, w3: vec4f, mb0: vec4f, mb1: vec4f, fr0: vec4f, fr1: vec4f, fx3: vec4f, fx4: vec4f, fx5: vec4f, fx6: vec4f, fx7: vec4f }
@group(0) @binding(0) var bg: texture_2d<f32>;
@group(0) @binding(1) var fg: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var<uniform> p: Params;
@group(0) @binding(4) var lut3: texture_3d<f32>;

struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  var pos = array<vec2f, 3>(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3));
  var uv = array<vec2f, 3>(vec2f(0, 1), vec2f(2, 1), vec2f(0, -1));
  var o: V; o.pos = vec4f(pos[i], 0, 1); o.uv = uv[i]; return o;
}

fn to_linear(c: vec3f) -> vec3f {
  return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}
fn to_srgb(c: vec3f) -> vec3f {
  let x = clamp(c, vec3f(0), vec3f(1));
  return select(1.055 * pow(x, vec3f(1.0 / 2.4)) - 0.055, x * 12.92, x <= vec3f(0.0031308));
}

// g0 = exposure, contrast, saturation, temperature; g1.x = tint.
// w0..w3 = per-channel lift, gain, gamma, offset (masters + colour wheels).
// Keep in step with gradeLinear() in this file.
fn grade(c0: vec3f) -> vec3f {
  let wb = vec3f(1.0 + 0.25 * p.g0.w, 1.0 - 0.25 * p.g1.x, 1.0 - 0.25 * p.g0.w);
  var c = max(c0 * exp2(p.g0.x) * wb, vec3f(0));
  c = 0.18 * pow(max(c / 0.18, vec3f(1e-6)), vec3f(p.g0.y));
  c = c * p.w1.rgb + p.w0.rgb * (vec3f(1) - c);
  c = pow(max(c, vec3f(0)), vec3f(1.0) / p.w2.rgb);
  c = c + p.w3.rgb;
  let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  return max(vec3f(l) + (c - vec3f(l)) * p.g0.z, vec3f(0));
}

fn cbcr(c: vec3f) -> vec2f {
  let y = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  return vec2f((c.b - y) / 1.8556, (c.r - y) / 1.5748);
}
// k0 = key colour (display RGB), on; k1 = tolerance, softness, spill.
// Returns the despilled colour and the alpha it keeps. Keep in step with keyPixel().
fn key(c: vec3f) -> vec4f {
  let kc = cbcr(p.k0.rgb);
  let pc = cbcr(c);
  let a = clamp((distance(pc, kc) - p.k1.x) / max(p.k1.y, 1e-4), 0.0, 1.0);
  let len = length(kc);
  let dir = select(vec2f(0), kc / len, len > 1e-6);
  let n = pc - max(dot(pc, dir), 0.0) * p.k1.z * dir;
  let y = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  let o = vec3f(y + 1.5748 * n.y, y - (0.2126 * 1.5748 * n.y + 0.0722 * 1.8556 * n.x) / 0.7152, y + 1.8556 * n.x);
  return vec4f(clamp(o, vec3f(0), vec3f(1)), a);
}

// fx2.z = denoise amount. An edge-keeping (bilateral) average over 5x5 taps:
// brightness only mixes with neighbours of similar brightness, while colour
// noise, which is blotchier, is averaged with a looser limit.
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn denoise(su: vec2f, c: vec4f, size: vec2f) -> vec4f {
  let px = (1.0 + p.fx2.z) / size;
  let y0 = luma(c.rgb);
  let sr = 0.02 + 0.1 * p.fx2.z;
  var ys = 0.0;
  var yw = 0.0;
  var cs = vec3f(0);
  var cw = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let s = textureSampleLevel(fg, smp, su + vec2f(f32(i), f32(j)) * px, 0.0).rgb;
      let y = luma(s);
      let d2 = f32(i * i + j * j);
      let ws = exp(-d2 / 4.5);
      let dy = (y - y0) / sr;
      let w = ws * exp(-0.5 * dy * dy);
      ys += y * w;
      yw += w;
      let w2 = ws * exp(-0.125 * dy * dy);
      cs += (s - vec3f(y)) * w2;
      cw += w2;
    }
  }
  return vec4f(clamp(vec3f(ys / yw) + cs / cw, vec3f(0), vec3f(1)), c.a);
}

// fx2.w = skin smoothing. How skin-like a colour is: hue between red and
// yellow, some saturation, not too dark. Keep in step with skinWeight().
fn skin(c: vec3f) -> f32 {
  let y = luma(c);
  let cb = (c.b - y) / 1.8556;
  let cr = (c.r - y) / 1.5748;
  let inHue = smoothstep(0.0, 0.03, cr) * smoothstep(0.0, 0.02, -cb) * (1.0 - smoothstep(0.08, 0.16, -cb));
  let inSat = smoothstep(0.015, 0.04, cr) * (1.0 - smoothstep(0.16, 0.24, cr));
  return inHue * inSat * smoothstep(0.08, 0.2, y);
}
// A wide edge-keeping average, mixed in only where the picture is skin, so
// pores and blemishes soften while eyes, lips, hair and outlines stay sharp.
fn smooth_skin(su: vec2f, c: vec4f, size: vec2f) -> vec4f {
  let k = skin(c.rgb);
  if (k <= 0.0) { return c; }
  // Reach and tolerance grow with the amount, so full strength is clearly
  // visible (about 1.6% of the width, wider than pores and fine lines).
  let reach = 0.004 + 0.012 * p.fx2.w;
  let r = vec2f(reach, reach * size.x / size.y);
  let tol = 0.05 + 0.08 * p.fx2.w;
  var acc = c.rgb;
  var wsum = 1.0;
  for (var i = 1; i < 32; i++) {
    let fi = f32(i);
    let a = fi * 2.39996;
    let s = textureSampleLevel(fg, smp, su + vec2f(cos(a), sin(a)) * sqrt(fi / 32.0) * r, 0.0).rgb;
    let d = (luma(s) - luma(c.rgb)) / tol;
    let w = exp(-0.5 * d * d) * skin(s);
    acc += s * w;
    wsum += w;
  }
  return vec4f(mix(c.rgb, acc / wsum, k * p.fx2.w), c.a);
}

// fx3.w = kaleidoscope wedges: the angle around the centre folded into one
// mirrored wedge that points up, so the top middle of the picture repeats
// all the way round. Keep in step with kaleidoAt().
fn kaleido(su: vec2f, aspect: f32) -> vec2f {
  let d = vec2f((su.x - 0.5) * aspect, su.y - 0.5);
  let r = length(d);
  let w = 6.2831853 / p.fx3.w;
  var a = atan2(d.y, d.x) + 1.5707963 + w * 0.5;
  a = a - w * floor(a / w);
  a = abs(a - w * 0.5) - 1.5707963;
  return vec2f(0.5 + r * cos(a) / aspect, 0.5 + r * sin(a));
}

// fx4.x = tilt-shift: a sharp band across the middle, blur growing above
// and below it, and livelier colour, like a photo of a model. Keep the blur
// reach in step with tiltBlurAt().
fn tilt_shift(su: vec2f, c0: vec4f, size: vec2f) -> vec4f {
  let a = p.fx4.x;
  let reach = a * 0.014 * smoothstep(0.08, 0.42, abs(su.y - 0.5));
  var c = c0;
  if (reach > 0.0) {
    let r = vec2f(reach, reach * size.x / size.y);
    var acc = c0;
    for (var i = 1; i < 32; i++) {
      let fi = f32(i);
      let t = fi * 2.39996;
      acc += textureSampleLevel(fg, smp, su + vec2f(cos(t), sin(t)) * sqrt(fi / 32.0) * r, 0.0);
    }
    c = acc / 32.0;
  }
  let y = dot(c.rgb, vec3f(0.2126, 0.7152, 0.0722));
  let pop = mix(vec3f(y), c.rgb, 1.0 + 0.45 * a);
  return vec4f(clamp((pop - 0.5) * (1.0 + 0.12 * a) + 0.5, vec3f(0), vec3f(1)), c.a);
}

// fx4.y = lens bulge: points near the middle sample closer to the centre, so
// it swells; the corners stay where they are. Keep in step with bulgeAt().
fn bulge(su: vec2f, aspect: f32) -> vec2f {
  let d = vec2f((su.x - 0.5) * aspect, su.y - 0.5);
  let rmax = 0.5 * sqrt(aspect * aspect + 1.0);
  let q = min(1.0, length(d) / rmax);
  let f = 1.0 - 0.55 * p.fx4.y * (1.0 - q * q);
  return vec2f(0.5 + d.x * f / aspect, 0.5 + d.y * f);
}

// A well-spread hash of a whole number to 0..1 (PCG), the same on every GPU.
// Keep in step with glitchHash().
fn pcg01(x: u32) -> f32 {
  let st = x * 747796405u + 2891336453u;
  let w = ((st >> ((st >> 28u) + 4u)) ^ st) * 277803737u;
  return f32((w >> 22u) ^ w) / 4294967295.0;
}

// fx4.z = glitch: on some frames (more often with more amount) a few bands
// of the picture jump sideways; the colours split where they do. Keep in
// step with glitchTearAt().
fn glitch_tear(y: f32, seed: f32) -> f32 {
  let a = p.fx4.z;
  let frame = u32(floor(seed / 0.618 + 0.5));
  if (pcg01(frame * 4u) > 0.25 + 0.6 * a) { return 0.0; }
  let band = u32(floor(y * mix(6.0, 24.0, pcg01(frame * 4u + 1u))));
  if (pcg01(frame * 131u + band * 7u + 2u) > 0.35 * a + 0.1) { return 0.0; }
  return (pcg01(frame * 131u + band * 7u + 3u) - 0.5) * 0.2 * a;
}

fn vhs_hash(x: f32) -> f32 { return fract(sin(x * 12.9898) * 43758.5453); }

// Sideways shift of one picture line (fraction of the width) at full strength.
fn vhs_shift(y: f32, seed: f32, h: f32) -> f32 {
  let line = floor(y * h * 0.5);
  let band = fract(seed * 0.07);
  let d = abs(y - band);
  let tear = (1.0 - smoothstep(0.0, 0.06, d)) * 0.012;
  return (vhs_hash(line + seed * 13.0) - 0.5) * 0.003 + tear * (vhs_hash(line * 0.37 + seed) - 0.3);
}

// The rest of the VHS look: colour smeared sideways and lifted off the
// luma, softer detail, scanlines and a little tape noise.
fn vhs(su: vec2f, c0: vec4f, size: vec2f) -> vec4f {
  let a = p.fx3.z;
  let d = vec2f(0.004 * a, 0.0);
  let l = textureSampleLevel(fg, smp, su - d, 0.0);
  let r = textureSampleLevel(fg, smp, su + d, 0.0);
  let soft = (l.rgb + r.rgb + 2.0 * c0.rgb) * 0.25;
  let y = dot(soft, vec3f(0.299, 0.587, 0.114));
  let bleed = vec3f(r.r, c0.g, l.b);
  var rgb = mix(c0.rgb, mix(vec3f(y), bleed, 1.15), a);
  let row = floor(su.y * size.y);
  rgb *= 1.0 - a * 0.18 * (1.0 - step(0.5, fract(row * 0.5)));
  let n = vhs_hash(row * 7.13 + floor(su.x * size.x * 0.25) * 1.31 + p.fx2.y * 3.7) - 0.5;
  rgb += vec3f(n * a * 0.06);
  return vec4f(clamp(rgb, vec3f(0), vec3f(1)), c0.a);
}

// fx4.w = halftone: each channel printed as dots on its own rotated grid,
// bigger dots where there is more ink. Keep in step with halftoneInk().
fn halftone_ink(su: vec2f, size: vec2f, angle: f32, ch: u32) -> f32 {
  let cell = p.fx4.w * size.y;
  let cs = cos(angle);
  let sn = sin(angle);
  let px = su * size;
  let q = vec2f(cs * px.x + sn * px.y, -sn * px.x + cs * px.y) / cell;
  let centre = (floor(q) + 0.5) * cell;
  let back = vec2f(cs * centre.x - sn * centre.y, sn * centre.x + cs * centre.y) / size;
  let s = textureSampleLevel(fg, smp, clamp(back, vec2f(0), vec2f(1)), 0.0);
  let level = select(select(s.b, s.g, ch == 1u), s.r, ch == 0u);
  let r = sqrt(max(0.0, 1.0 - level)) * 0.7071;
  let d = length(fract(q) - 0.5);
  let aa = 1.0 / cell;
  return 1.0 - smoothstep(r - aa, r + aa, d);
}

fn halftone(su: vec2f, c: vec4f, size: vec2f) -> vec4f {
  let r = 1.0 - halftone_ink(su, size, 0.2618, 0u);
  let g = 1.0 - halftone_ink(su, size, 1.309, 1u);
  let b = 1.0 - halftone_ink(su, size, 0.0, 2u);
  return vec4f(r, g, b, c.a);
}

// Sobel edge strength of brightness around su, scaled for resolution.
fn luma_edge(su: vec2f, size: vec2f) -> f32 {
  let px = max(1.0, size.y / 720.0) / size;
  let w = vec3f(0.2126, 0.7152, 0.0722);
  let tl = dot(textureSampleLevel(fg, smp, su + vec2f(-px.x, -px.y), 0.0).rgb, w);
  let tc = dot(textureSampleLevel(fg, smp, su + vec2f(0.0, -px.y), 0.0).rgb, w);
  let tr = dot(textureSampleLevel(fg, smp, su + vec2f(px.x, -px.y), 0.0).rgb, w);
  let ml = dot(textureSampleLevel(fg, smp, su + vec2f(-px.x, 0.0), 0.0).rgb, w);
  let mr = dot(textureSampleLevel(fg, smp, su + vec2f(px.x, 0.0), 0.0).rgb, w);
  let bl = dot(textureSampleLevel(fg, smp, su + vec2f(-px.x, px.y), 0.0).rgb, w);
  let bc = dot(textureSampleLevel(fg, smp, su + vec2f(0.0, px.y), 0.0).rgb, w);
  let br = dot(textureSampleLevel(fg, smp, su + vec2f(px.x, px.y), 0.0).rgb, w);
  let gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
  let gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);
  return length(vec2f(gx, gy));
}

// fx5.y = cartoon: flat colour tones with dark ink lines where the
// brightness changes sharply (Sobel). Keep in step with cartoonInk() and
// cartoonTone().
fn cartoon(su: vec2f, c: vec4f, size: vec2f) -> vec4f {
  let ink = smoothstep(0.12, 0.35, luma_edge(su, size));
  let flat = floor(clamp(c.rgb, vec3f(0), vec3f(1)) * 4.0 + 0.5) / 4.0;
  return vec4f(mix(c.rgb, flat * (1.0 - ink), p.fx5.y), c.a);
}

// fx5.w = sketch: grey pencil strokes where brightness changes, a light
// shading of the dark parts, on white paper. Keep in step with sketchTone().
fn sketch(su: vec2f, c: vec4f, size: vec2f) -> vec4f {
  let e = smoothstep(0.05, 0.4, luma_edge(su, size));
  let y = dot(c.rgb, vec3f(0.2126, 0.7152, 0.0722));
  let v = clamp(1.0 - 0.85 * e - 0.25 * (1.0 - y), 0.0, 1.0);
  return vec4f(mix(c.rgb, vec3f(v), p.fx5.w), c.a);
}

// fx6.x = ripple: the sample point drifts in slow waves (fx6.y = time).
// Keep in step with rippleShift().
fn ripple(su: vec2f) -> vec2f {
  let a = p.fx6.x;
  let ph = p.fx6.y;
  let dx = a * (0.006 * sin(su.y * 26.0 + ph * 4.0) + 0.003 * sin(su.y * 63.0 + ph * 7.3));
  let dy = a * 0.004 * sin(su.x * 21.0 + ph * 3.1);
  return clamp(su + vec2f(dx, dy), vec2f(0), vec2f(1));
}

// fx7.x = outline: white fills see-through pixels that have something solid
// within the outline width (16 taps on a ring, and a ring half as wide).
// Keep in step with outlined().
fn outline(su: vec2f, c: vec4f, size: vec2f) -> vec4f {
  let r = vec2f(p.fx7.x * size.y / size.x, p.fx7.x);
  var near = 0.0;
  for (var i = 0; i < 16; i++) {
    let a = f32(i) * 0.3926991;
    let d = vec2f(cos(a), sin(a)) * r;
    near = max(near, textureSampleLevel(fg, smp, su + d, 0.0).a);
    near = max(near, textureSampleLevel(fg, smp, su + d * 0.5, 0.0).a);
  }
  let stroke = clamp((near - c.a) * 1.5, 0.0, 1.0);
  let na = c.a + stroke * (1.0 - c.a);
  if (na <= 1e-6) { return vec4f(c.rgb, 0.0); }
  let w = stroke * (1.0 - c.a);
  return vec4f((c.rgb * c.a + vec3f(w)) / na, na);
}

// fx7.w = lens flare: warm light at a drifting source in the top left, a
// sideways streak and three tinted ghosts towards the far corner. Keep in
// step with flareAt().
fn lens_flare(su: vec2f, aspect: f32) -> vec3f {
  let l = vec2f(0.22 + 0.04 * sin(p.fx6.y * 0.35), 0.18 + 0.02 * cos(p.fx6.y * 0.27));
  let d = vec2f((su.x - l.x) * aspect, su.y - l.y);
  let r2 = dot(d, d);
  let core = exp(-r2 / 0.003) * 1.1 + exp(-r2 / 0.04) * 0.3;
  let streak = exp(-abs(d.y) / 0.005) * exp(-abs(d.x) / 0.45) * 0.45;
  var out = vec3f(1.0, 0.82, 0.58) * (core + streak);
  let ts = array<f32, 3>(1.45, 1.9, 2.45);
  let rs = array<f32, 3>(0.045, 0.03, 0.085);
  let tints = array<vec3f, 3>(vec3f(0.6, 1.0, 0.7), vec3f(1.0, 0.6, 0.9), vec3f(0.5, 0.75, 1.0));
  for (var i = 0; i < 3; i++) {
    let g = l + (vec2f(0.5) - l) * ts[i];
    let gd = length(vec2f((su.x - g.x) * aspect, su.y - g.y));
    out += tints[i] * smoothstep(rs[i], rs[i] * 0.55, gd) * 0.16;
  }
  return out * p.fx7.w;
}

// fx7.y = drop shadow: the picture's alpha, softened and moved down and
// right, as black under the see-through parts. Keep in step with shadowed().
fn drop_shadow(su: vec2f, c: vec4f, size: vec2f) -> vec4f {
  let o = vec2f(0.025 * size.y / size.x, 0.025);
  let r = o * 0.6;
  var near = 0.0;
  for (var i = 0; i < 12; i++) {
    let a = f32(i) * 0.5235988;
    near += textureSampleLevel(fg, smp, su - o + vec2f(cos(a), sin(a)) * r, 0.0).a;
  }
  near = (near / 12.0 + textureSampleLevel(fg, smp, su - o, 0.0).a) * 0.5;
  let sa = near * 0.75 * p.fx7.y * (1.0 - c.a);
  let na = c.a + sa;
  if (na <= 1e-6) { return vec4f(c.rgb, 0.0); }
  return vec4f(c.rgb * c.a / na, na);
}

// fx6.w = swirl. Keep in step with swirlAt().
fn swirl(su: vec2f, aspect: f32) -> vec2f {
  let d = vec2f((su.x - 0.5) * aspect, su.y - 0.5);
  let k = max(0.0, 1.0 - length(d) / 0.45);
  let a = p.fx6.w * k * k;
  let cs = cos(a);
  let sn = sin(a);
  return vec2f(0.5 + (cs * d.x - sn * d.y) / aspect, 0.5 + sn * d.x + cs * d.y);
}

// fx6.z = neon edges: outlines glow in the picture's own colour, pushed to
// full strength, over a near-black picture. Keep in step with neonGlow().
fn neon_edges(su: vec2f, c: vec4f, size: vec2f) -> vec4f {
  let e = smoothstep(0.08, 0.45, luma_edge(su, size));
  let hue = c.rgb / max(max(c.r, max(c.g, c.b)), 0.15);
  let lit = clamp(hue * e * 1.4 + c.rgb * 0.06, vec3f(0), vec3f(1));
  return vec4f(mix(c.rgb, lit, p.fx6.z), c.a);
}

// fx = blur radius (fraction of width), sharpen, vignette. Taps follow a
// golden-angle spiral so a single pass gives an even blur.
fn fetch(su0: vec2f) -> vec4f {
  let size = vec2f(textureDimensions(fg));
  var su = su0;
  // fx7.z = flip: bit 1 mirrors left to right, bit 2 upside down.
  let flip = u32(p.fx7.z + 0.5);
  if ((flip & 1u) != 0u) { su.x = 1.0 - su.x; }
  if ((flip & 2u) != 0u) { su.y = 1.0 - su.y; }
  if (p.fx3.w > 0.0) { su = kaleido(su, size.x / size.y); }
  if (p.fx4.y > 0.0) { su = bulge(su, size.x / size.y); }
  if (p.fx6.x > 0.0) { su = ripple(su); }
  if (p.fx6.w > 0.0) { su = swirl(su, size.x / size.y); }
  // fx5.z = pixelate: every point samples the middle of its square block.
  if (p.fx5.z > 0.0) {
    let cell = vec2f(p.fx5.z * size.y);
    su = clamp((floor(su * size / cell) + 0.5) * cell / size, vec2f(0), vec2f(1));
  }
  // fx3.z = VHS: each line nudged sideways, more in a band that rolls down
  // the picture.
  if (p.fx3.z > 0.0) { su = vec2f(su.x + vhs_shift(su.y, p.fx2.y, size.y) * p.fx3.z, su.y); }
  var tear = 0.0;
  if (p.fx4.z > 0.0) {
    tear = glitch_tear(su.y, p.fx2.y);
    su = vec2f(fract(su.x + tear), su.y);
  }
  var c = textureSampleLevel(fg, smp, su, 0.0);
  if (tear != 0.0) {
    let d = vec2f(abs(tear) * 0.6 + 0.004 * p.fx4.z, 0.0);
    c = vec4f(textureSampleLevel(fg, smp, su + d, 0.0).r, c.g, textureSampleLevel(fg, smp, su - d, 0.0).b, c.a);
  }
  if (p.fx3.z > 0.0) { c = vhs(su, c, size); }
  // fx3.x = RGB split: red pulled one way, blue the other, more towards the edges.
  if (p.fx3.x > 0.0) {
    let d = vec2f(p.fx3.x * (0.4 + 1.2 * length(su - vec2f(0.5))), 0.0);
    let r = textureSampleLevel(fg, smp, su + d, 0.0);
    let b = textureSampleLevel(fg, smp, su - d, 0.0);
    c = vec4f(r.r, c.g, b.b, max(c.a, max(r.a, b.a)));
  }
  // fx3.y = posterize: each channel snapped to this many levels.
  if (p.fx3.y > 0.0) {
    let n = p.fx3.y - 1.0;
    c = vec4f(floor(c.rgb * n + 0.5) / n, c.a);
  }
  if (p.fx2.z > 0.0) { c = denoise(su, c, size); }
  if (p.fx5.y > 0.0) { c = cartoon(su, c, size); }
  if (p.fx5.w > 0.0) { c = sketch(su, c, size); }
  if (p.fx6.z > 0.0) { c = neon_edges(su, c, size); }
  if (p.fx7.x > 0.0) { c = outline(su, c, size); }
  if (p.fx7.y > 0.0) { c = drop_shadow(su, c, size); }
  if (p.fx2.w > 0.0) { c = smooth_skin(su, c, size); }
  if (p.fx.x > 0.0) {
    let r = vec2f(p.fx.x, p.fx.x * size.x / size.y);
    var acc = c;
    for (var i = 1; i < 48; i++) {
      let fi = f32(i);
      let a = fi * 2.39996;
      acc += textureSampleLevel(fg, smp, su + vec2f(cos(a), sin(a)) * sqrt(fi / 48.0) * r, 0.0);
    }
    c = acc / 48.0;
  }
  // fx5.x = zoom blur: samples along the line to the middle, averaged.
  if (p.fx5.x > 0.0) {
    // A per-pixel offset hides the steps between samples.
    let pix = vec2u(su * size);
    let j = pcg01(pix.x * 1973u + pix.y * 9277u);
    var acc = c;
    for (var i = 1; i < 32; i++) {
      let k = 1.0 - p.fx5.x * (f32(i) - j) / 31.0;
      acc += textureSampleLevel(fg, smp, vec2f(0.5) + (su - vec2f(0.5)) * k, 0.0);
    }
    c = acc / 32.0;
  }
  if (p.fx4.x > 0.0) { c = tilt_shift(su, c, size); }
  if (p.fx.y > 0.0) {
    let px = 1.0 / size;
    let n = textureSampleLevel(fg, smp, su + vec2f(px.x, 0), 0.0) + textureSampleLevel(fg, smp, su - vec2f(px.x, 0), 0.0)
      + textureSampleLevel(fg, smp, su + vec2f(0, px.y), 0.0) + textureSampleLevel(fg, smp, su - vec2f(0, px.y), 0.0);
    c = vec4f(clamp(c.rgb + (c.rgb - n.rgb * 0.25) * p.fx.y, vec3f(0), vec3f(1)), c.a);
  }
  // fx.w = glow: the bright parts, spread wide and added back.
  if (p.fx.w > 0.0) {
    let r = vec2f(0.03, 0.03 * size.x / size.y);
    var g = vec3f(0);
    for (var i = 0; i < 32; i++) {
      let fi = f32(i) + 0.5;
      let a = fi * 2.39996;
      let s = textureSampleLevel(fg, smp, su + vec2f(cos(a), sin(a)) * sqrt(fi / 32.0) * r, 0.0).rgb;
      // Keep in step with glowWeight().
      let w = clamp((max(s.r, max(s.g, s.b)) - 0.55) / 0.45, 0.0, 1.0);
      g += s * w * w;
    }
    c = vec4f(c.rgb + g / 32.0 * p.fx.w, c.a);
  }
  if (p.fx4.w > 0.0) { c = halftone(su, c, size); }
  if (p.fx7.w > 0.0) { c = vec4f(c.rgb + lens_flare(su0, size.x / size.y) * c.a, c.a); }
  // fx2 = grain amount, seed: fine noise, strongest in the mid-tones.
  if (p.fx2.x > 0.0) {
    let px = floor(su * size);
    let n = fract(sin(dot(px + vec2f(p.fx2.y * 37.0, p.fx2.y * 91.0), vec2f(12.9898, 78.233))) * 43758.5453) - 0.5;
    let y = dot(c.rgb, vec3f(0.2126, 0.7152, 0.0722));
    c = vec4f(c.rgb + vec3f(n * p.fx2.x * 0.22 * (0.4 + 2.4 * y * (1.0 - y))), c.a);
  }
  if (p.fx.z > 0.0) {
    // Keep in step with vignetteAt().
    let d = length(su - vec2f(0.5)) / 0.70710678;
    c = vec4f(c.rgb * (1.0 - p.fx.z * smoothstep(0.35, 1.0, d)), c.a);
  }
  return c;
}

// m0 = centre x, y, half width, half height (picture fractions);
// m1 = on, ellipse, feather (fraction of width), invert. Keep in step with maskAt().
// A heart in box units (half width and height 1, y up, tip at -1). Keep in
// step with heartDistance().
fn heart_sd(q: vec2f) -> f32 {
  let hp = vec2f(abs(q.x) * 0.6, q.y * 0.55 + 0.55);
  var d: f32;
  if (hp.x + hp.y > 1.0) {
    d = length(hp - vec2f(0.25, 0.75)) - 0.35355;
  } else {
    let a = hp - vec2f(0.0, 1.0);
    let b = hp - vec2f(0.5 * max(hp.x + hp.y, 0.0));
    d = sqrt(min(dot(a, a), dot(b, b))) * sign(hp.x - hp.y);
  }
  return d / 0.55;
}

fn mask(su: vec2f) -> f32 {
  if (p.m1.x == 0.0) { return 1.0; }
  let size = vec2f(textureDimensions(fg));
  let aspect = size.y / size.x;
  let d = vec2f(abs(su.x - p.m0.x), abs(su.y - p.m0.y) * aspect);
  let h = vec2f(p.m0.z, p.m0.w * aspect);
  var sd: f32;
  if (p.m1.y > 2.5) {
    sd = heart_sd(vec2f(d.x / h.x, -(su.y - p.m0.y) * aspect / h.y)) * min(h.x, h.y);
  } else if (p.m1.y > 1.5) {
    sd = (d.x / h.x + d.y / h.y - 1.0) * min(h.x, h.y) * 0.70710678;
  } else if (p.m1.y > 0.5) {
    sd = (length(d / h) - 1.0) * min(h.x, h.y);
  } else {
    let q = d - h;
    sd = length(max(q, vec2f(0))) + min(max(q.x, q.y), 0.0);
  }
  var a = select(select(0.0, 1.0, sd <= 0.0), clamp(-sd / p.m1.z, 0.0, 1.0), p.m1.z > 0.0);
  return select(a, 1.0 - a, p.m1.w > 0.0);
}

// t0 = x, y (frame fractions, y up), scale, rotation (radians, anticlockwise);
// t1 = crop left, right, top, bottom. Keep in step with sourceUv() in this file.
fn src_uv(uv: vec2f) -> vec2f { return src_uv_at(uv, p.t0); }
fn src_uv_at(uv: vec2f, t0: vec4f) -> vec2f {
  let size = vec2f(textureDimensions(fg));
  let q = (uv - vec2f(0.5) - vec2f(t0.x, -t0.y)) * size;
  let c = cos(t0.w);
  let s = sin(t0.w);
  return vec2f(c * q.x - s * q.y, s * q.x + c * q.y) / t0.z / size + vec2f(0.5);
}

// The picture (effects, crop and mask applied) at output uv, placed by t0.
fn layer_at(uv: vec2f, t0: vec4f) -> vec4f {
  let su = src_uv_at(uv, t0);
  let inside = su.x >= p.t1.x && su.x <= 1.0 - p.t1.y && su.y >= p.t1.z && su.y <= 1.0 - p.t1.w;
  var c = fetch(su);
  // _a bit 0: an adjustment layer reading the (linear) picture below.
  if ((p._a & 1u) != 0u) { c = vec4f(to_srgb(c.rgb), c.a); }
  c.a = select(0.0, c.a, inside) * mask(su);
  return c;
}

// _b = 1: motion blur. mb0 / mb1 = change in x, y, scale (ratio) and
// rotation when the shutter opens / closes; the picture is averaged along
// that path (premultiplied, so edges fade rather than darken).
const MOTION_TAPS = 16;
fn moving_layer(uv: vec2f) -> vec4f {
  var acc = vec4f(0);
  for (var i = 0; i < MOTION_TAPS; i++) {
    let s = (f32(i) + 0.5) / f32(MOTION_TAPS);
    let d = mix(p.mb0, p.mb1, s);
    let c = layer_at(uv, vec4f(p.t0.xy + d.xy, p.t0.z * d.z, p.t0.w + d.w));
    acc += vec4f(c.rgb * c.a, c.a);
  }
  acc = acc / f32(MOTION_TAPS);
  return vec4f(select(vec3f(0), acc.rgb / acc.a, acc.a > 1e-6), acc.a);
}

// fr0 = corner roundness (fraction of half the shorter side), border width
// (fraction of the shorter side), shadow 0..1, on; fr1.rgb = border colour.
// Signed distance (source pixels) from source pixel point q to the edge of
// the cropped picture with rounded corners, and half the shorter side.
// Where the picture is in its texture (uv): a frame of another shape is
// fitted into the texture with see-through bars, so its edges are found by
// a binary search on the alpha along the middle row and column. A picture
// that is see-through in the middle (a logo, a cutout) counts as the whole
// texture.
fn edge_at(start: vec2f, end: vec2f) -> vec2f {
  var lo = start;
  var hi = end;
  for (var i = 0; i < 10; i++) {
    let mid = (lo + hi) * 0.5;
    if (textureSampleLevel(fg, smp, mid, 0.0).a > 0.5) { hi = mid; } else { lo = mid; }
  }
  return hi;
}
fn pic_rect() -> vec4f {
  let c = vec2f(0.5);
  if (textureSampleLevel(fg, smp, c, 0.0).a <= 0.5) { return vec4f(0, 0, 1, 1); }
  let l = edge_at(vec2f(0.0, 0.5), c).x;
  let r = edge_at(vec2f(1.0, 0.5), c).x;
  let t = edge_at(vec2f(0.5, 0.0), c).y;
  let b = edge_at(vec2f(0.5, 1.0), c).y;
  return vec4f(l, t, r, b);
}
fn frame_sd(q: vec2f, size: vec2f) -> vec2f {
  let pr = pic_rect();
  let lo = max(vec2f(p.t1.x, p.t1.z), pr.xy) * size;
  let hi = min(vec2f(1.0 - p.t1.y, 1.0 - p.t1.w), pr.zw) * size;
  let half = max((hi - lo) * 0.5, vec2f(1.0));
  let short = min(half.x, half.y);
  let r = clamp(p.fr0.x, 0.0, 1.0) * short;
  let d = abs(q - (lo + hi) * 0.5) - half + vec2f(r);
  return vec2f(length(max(d, vec2f(0))) + min(max(d.x, d.y), 0.0) - r, short);
}
// Round the corners, draw the border and put a soft shadow under the
// picture. c and a are the layer's (linear) colour and alpha at uv.
fn framed(uv: vec2f, c0: vec3f, a0: f32) -> vec4f {
  let size = vec2f(textureDimensions(fg));
  let q = src_uv_at(uv, p.t0) * size;
  let s = frame_sd(q, size);
  let aa = max(fwidth(s.x), 1e-3);
  let inside = clamp(0.5 - s.x / aa, 0.0, 1.0);
  var c = c0;
  var a = a0 * inside;
  if (p.fr0.y > 0.0) {
    let bw = p.fr0.y * 2.0 * s.y;
    let t = clamp((s.x + bw) / aa + 0.5, 0.0, 1.0) * inside;
    c = mix(c, to_linear(p.fr1.rgb), t);
    a = max(a, t);
  }
  if (p.fr0.z > 0.0) {
    // Below the picture and soft, sized to it so it scales with the clip.
    let sh = frame_sd(q - vec2f(0.0, 0.08 * s.y), size);
    let soft = 0.3 * s.y;
    let sa = p.fr0.z * 0.85 * (1.0 - smoothstep(-0.5 * soft, soft, sh.x));
    let oa = a + sa * (1.0 - a);
    c = select(vec3f(0), c * a / oa, oa > 1e-6);
    a = oa;
  }
  return vec4f(c, a);
}

// fr1.w = 1: fill the frame around the picture with a blurred copy of it,
// enlarged to cover the whole frame.
fn blur_fill(uv: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(fg));
  let out = vec2f(textureDimensions(bg));
  let pr = pic_rect();
  let ps = (pr.zw - pr.xy) * size;
  let ao = out.x / out.y;
  let asrc = ps.x / max(ps.y, 1.0);
  var cu = uv;
  if (asrc > ao) { cu.x = 0.5 + (uv.x - 0.5) * ao / asrc; } else { cu.y = 0.5 + (uv.y - 0.5) * asrc / ao; }
  // A little closer still, so the soft edges of the blur stay out of view.
  cu = vec2f(0.5) + (cu - vec2f(0.5)) * 0.9;
  let su = pr.xy + cu * (pr.zw - pr.xy);
  // A wide, soft blur: taps on a golden-angle spiral, weighted to the middle.
  let r = vec2f(0.07, 0.07 * asrc) * (pr.zw - pr.xy);
  var acc = vec3f(0);
  var w = 0.0;
  for (var i = 0; i < 64; i++) {
    let fi = f32(i) + 0.5;
    let a = fi * 2.39996;
    let d = sqrt(fi / 64.0);
    let k = exp(-2.0 * d * d);
    acc += textureSampleLevel(fg, smp, clamp(su + vec2f(cos(a), sin(a)) * d * r, pr.xy, pr.zw), 0.0).rgb * k;
    w += k;
  }
  return acc / w;
}

@fragment fn blend(v: V) -> @location(0) vec4f {
  let b4 = textureSample(bg, smp, v.uv);
  let b = b4.rgb;
  var f4: vec4f;
  if (p._b == 1u) { f4 = moving_layer(v.uv); } else { f4 = layer_at(v.uv, p.t0); }
  if (p.k0.w > 0.0) {
    let k = key(f4.rgb);
    f4 = vec4f(k.rgb, f4.a * k.a);
  }
  // lk = low, high, softness (brightness 0..1), on. Keep in step with lumaKeyAlpha().
  if (p.lk.w > 0.0) {
    let y = dot(f4.rgb, vec3f(0.2126, 0.7152, 0.0722));
    let s = max(p.lk.z, 1e-4);
    // The soft edge is centred on each limit; a limit at 0 or 1 cuts nothing.
    let lo = select(clamp((y - p.lk.x) / s + 0.5, 0.0, 1.0), 1.0, p.lk.x <= 0.0);
    let hi = select(clamp((p.lk.y - y) / s + 0.5, 0.0, 1.0), 1.0, p.lk.y >= 1.0);
    f4.a = f4.a * lo * hi;
  }
  var f = grade(to_linear(f4.rgb));
  // lut = mix, points per side. A LUT works on display (sRGB-coded) values.
  let g = to_srgb(f);
  let n = max(p.lut.y, 2.0);
  let looked = textureSampleLevel(lut3, smp, g * ((n - 1.0) / n) + vec3f(0.5 / n), 0.0).rgb;
  f = select(f, to_linear(mix(g, looked, p.lut.x)), p.lut.x > 0.0);
  if (p.fr0.w > 0.0) {
    let fr = framed(v.uv, f, f4.a);
    f = fr.rgb;
    f4.a = fr.a;
  }
  if (p.fr1.w > 0.0) {
    // Only where the picture (with its rounded corners) is not: keyed and
    // masked parts of the picture still show what is below.
    let size = vec2f(textureDimensions(fg));
    let sd = frame_sd(src_uv_at(v.uv, p.t0) * size, size).x;
    let outside = clamp(0.5 + sd / max(fwidth(sd), 1e-3), 0.0, 1.0);
    let fa = outside * (1.0 - f4.a);
    let fill = grade(to_linear(blur_fill(v.uv))) * 0.8;
    let oa = f4.a + fa;
    f = select(fill, (f * f4.a + fill * fa) / oa, oa > 1e-6);
    f4.a = oa;
  }
  var m: vec3f;
  switch p.mode {
    case 1u: { m = vec3f(1) - (vec3f(1) - b) * (vec3f(1) - f); }
    case 2u: { m = b * f; }
    case 3u: { m = b + f; }
    default: { m = f; }
  }
  // Straight-alpha "over" with the blend mode applied only where there is
  // something below (W3C compositing). With an opaque backdrop (ba = 1) this
  // is mix(b, m, a).
  let a = f4.a * p.opacity;
  let ba = b4.a;
  let oa = a + ba * (1.0 - a);
  let mc = mix(f, m, ba);
  let oc = select(vec3f(0), (a * mc + ba * (1.0 - a) * b) / oa, oa > 1e-6);
  return vec4f(oc, oa);
}

// Premultiplied for the canvas; alpha is 1 unless the compositor is transparent.
@fragment fn present(v: V) -> @location(0) vec4f {
  let c = textureSample(bg, smp, v.uv);
  return vec4f(to_srgb(c.rgb) * c.a, c.a);
}
`;

/**
 * `transparent`: start from see-through instead of black, so uncovered
 * areas and keyed or masked parts stay transparent (PNG sequences).
 */
export async function createCompositor(canvas: HTMLCanvasElement, opts: { transparent?: boolean } = {}): Promise<Compositor> {
  const gpu = await GpuCompositor.create(canvas, !!opts.transparent).catch(() => null);
  return gpu ? new RecoveringCompositor(canvas, gpu) : new Canvas2dCompositor(canvas);
}

/**
 * Browsers can take a GPU device away at any time (driver update, GPU
 * process crash, a laptop switching GPUs). The canvas already holds a WebGPU
 * context, so the 2D path is no longer an option: get a new device, then
 * draw the last frame again so the viewer never stays black.
 */
class RecoveringCompositor implements Compositor {
  readonly kind = "webgpu" as const;
  private last: readonly Layer[] = [];
  private rebuilding = false;
  private disposed = false;
  /** Times the device was replaced, for diagnostics. */
  recoveries = 0;
  private readonly transparent: boolean;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private inner: GpuCompositor | null,
  ) {
    this.transparent = inner?.transparent ?? false;
    this.watch(inner);
  }

  get current(): GpuCompositor | null {
    return this.inner;
  }

  render(layers: readonly Layer[]): void {
    this.last = layers;
    try {
      this.inner?.render(layers);
    } catch (e) {
      // A device lost mid-frame; the lost handler brings a new one.
      console.warn("framewright: frame dropped", e);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.inner?.dispose();
    this.inner = null;
  }

  private losses: number[] = [];

  private watch(c: GpuCompositor | null): void {
    void c?.lost.then(() => {
      if (this.disposed || this.inner !== c) return;
      this.inner = null;
      // A device that keeps dying (broken driver, blocklisted GPU) is not
      // worth chasing forever: give up after 5 losses in 30 s.
      const now = performance.now();
      this.losses = [...this.losses.filter((t) => now - t < 30_000), now];
      if (this.losses.length > 5) {
        console.error("framewright: the GPU keeps resetting; reload the page to try again");
        return;
      }
      void this.rebuild();
    });
  }

  private async rebuild(): Promise<void> {
    if (this.rebuilding) return;
    this.rebuilding = true;
    for (let attempt = 0; attempt < 5 && !this.disposed; attempt++) {
      const c = await GpuCompositor.create(this.canvas, this.transparent).catch(() => null);
      if (c) {
        if (this.disposed) {
          c.dispose();
          break;
        }
        this.inner = c;
        this.recoveries++;
        this.watch(c);
        c.render(this.last);
        break;
      }
      await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
    }
    this.rebuilding = false;
  }
}

/**
 * One compositor per canvas element, shared by every Player that draws on
 * it. A canvas keeps the first context it hands out, so a Player made after
 * a remount (React StrictMode, a resolution change) must reuse it; letting
 * the old Player destroy its device would blank the new one. Released after
 * the last user lets go, one task later so a quick remount keeps it.
 */
const shared = new WeakMap<HTMLCanvasElement, { c: Promise<Compositor>; users: number }>();

export function acquireCompositor(canvas: HTMLCanvasElement): Promise<Compositor> {
  let entry = shared.get(canvas);
  if (!entry) {
    entry = { c: createCompositor(canvas), users: 0 };
    shared.set(canvas, entry);
  }
  entry.users++;
  return entry.c;
}

export function releaseCompositor(canvas: HTMLCanvasElement): void {
  const entry = shared.get(canvas);
  if (!entry) return;
  entry.users--;
  setTimeout(() => {
    if (entry.users > 0 || shared.get(canvas) !== entry) return;
    shared.delete(canvas);
    void entry.c.then((c) => c.dispose());
  }, 0);
}

class GpuCompositor implements Compositor {
  readonly kind = "webgpu" as const;
  private layerTex: GPUTexture[] = [];
  private params: GPUBuffer[] = [];
  private acc: [GPUTexture, GPUTexture];
  private size: [number, number];

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly device: GPUDevice,
    private readonly ctx: GPUCanvasContext,
    private readonly blendPipe: GPURenderPipeline,
    private readonly presentPipe: GPURenderPipeline,
    private readonly sampler: GPUSampler,
    /**
     * Held for the device's lifetime: Chrome can lose a device whose adapter
     * was garbage collected ("A valid external Instance reference no longer
     * exists"), seen in headless runs.
     */
    readonly adapter: GPUAdapter,
    readonly transparent = false,
  ) {
    let mine = false;
    this.lost = device.lost.then(() => {
      if (!mine) console.warn("framewright: GPU device lost, recovering");
    });
    this.disposeMine = () => {
      mine = true;
    };
    this.size = [canvas.width, canvas.height];
    this.acc = [this.accTex(), this.accTex()];
  }

  private accTex(): GPUTexture {
    return this.device.createTexture({
      size: this.size,
      format: "rgba16float",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
  }

  /** The viewer canvas changes size with the project resolution. */
  private fitCanvas(): void {
    const { width, height } = this.canvas;
    if (width === this.size[0] && height === this.size[1]) return;
    for (const t of [...this.layerTex, ...this.acc]) t.destroy();
    this.binds.clear();
    this.layerTex = [];
    this.shown = [];
    this.size = [width, height];
    this.acc = [this.accTex(), this.accTex()];
  }

  static async create(canvas: HTMLCanvasElement, transparent = false): Promise<GpuCompositor | null> {
    const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
    if (!gpu) return null;
    const adapter = await gpu.requestAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    const ctx = canvas.getContext("webgpu");
    if (!ctx) return null;
    const format = gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format, alphaMode: transparent ? "premultiplied" : "opaque" });
    const module = device.createShaderModule({ code: SHADER });
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "3d" } },
      ],
    });
    const pipeLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const pipe = (entryPoint: string, target: GPUTextureFormat) =>
      device.createRenderPipeline({
        layout: pipeLayout,
        vertex: { module, entryPoint: "vs" },
        fragment: { module, entryPoint, targets: [{ format: target }] },
      });
    const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    return new GpuCompositor(canvas, device, ctx, pipe("blend", "rgba16float"), pipe("present", format), sampler, adapter, transparent);
  }

  render(layers: readonly Layer[]): void {
    const { device } = this;
    this.fitCanvas();
    const enc = device.createCommandEncoder();
    // Start from black (or see-through).
    enc.beginRenderPass({
      colorAttachments: [{ view: this.acc[0].createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, this.transparent ? 0 : 1] }],
    }).end();
    let src = 0;
    layers.forEach((layer, i) => {
      // An adjustment layer reads the picture so far instead of an upload.
      const tex = layer.adjust ? this.acc[src]! : this.layer(i);
      if (!layer.adjust) this.upload(layer.image, tex, i);
      const params = this.param(i);
      // Curves are baked together with the LUT (at its mix) into one LUT used at full strength.
      const baked = !!(layer.curves || layer.qualifier);
      const lut = baked
        ? this.curveTexture(layer)
        : layer.lut && layer.lut.mix > 0
          ? this.lutTexture(layer.lut.id)
          : null;
      const lutMix = baked ? 1 : (layer.lut?.mix ?? 0);
      device.queue.writeBuffer(params, 0, layerUniform(layer, lut ? lutMix : 0, lut ? lut.width : 2));
      const dst = 1 - src;
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: this.acc[dst]!.createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 1] }],
      });
      pass.setPipeline(this.blendPipe);
      pass.setBindGroup(0, this.bind(this.blendPipe, this.acc[src]!, tex, params, lut ?? this.noLut()));
      pass.draw(3);
      pass.end();
      src = dst;
    });
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 1] }],
    });
    pass.setPipeline(this.presentPipe);
    pass.setBindGroup(0, this.bind(this.presentPipe, this.acc[src]!, this.acc[src]!, this.param(0), this.noLut()));
    pass.draw(3);
    pass.end();
    device.queue.submit([enc.finish()]);
  }

  /**
   * Copy a decoded frame into a layer texture on the GPU. Some GPU and
   * driver pairs refuse copies from canvases holding decoded video (seen on
   * SwiftShader, the software GPU used in CI and VMs). After the first
   * refusal the frame's pixels are read back and written with writeTexture:
   * slower, but it works everywhere.
   */
  private upload(image: HTMLCanvasElement | OffscreenCanvas, tex: GPUTexture, i: number): void {
    const w = Math.min(this.canvas.width, image.width);
    const h = Math.min(this.canvas.height, image.height);
    if (w === 0 || h === 0) return;
    // A title, fill or still already in this layer's texture needs no new copy.
    if (this.shown[i] === image) return;
    this.shown[i] = null;
    const keep = isStill(image) ? image : null;
    if (!this.cpuUpload) {
      try {
        this.device.queue.copyExternalImageToTexture({ source: image }, { texture: tex }, [w, h]);
        this.shown[i] = keep;
        return;
      } catch {
        this.cpuUpload = true;
        console.warn("framewright: GPU frame copy refused, using the CPU upload path");
      }
    }
    const ctx = (image as HTMLCanvasElement).getContext("2d") as CanvasRenderingContext2D | null;
    if (!ctx) return;
    const px = ctx.getImageData(0, 0, w, h);
    this.device.queue.writeTexture({ texture: tex }, px.data, { bytesPerRow: w * 4 }, [w, h]);
    this.shown[i] = keep;
  }

  /** The unchanging picture each layer texture holds now, if any (see still-images). */
  private shown: (object | null)[] = [];

  /** True after the first refused GPU copy (see upload). */
  private cpuUpload = false;

  /** Settles when the device is gone, for any reason. */
  readonly lost: Promise<void>;
  private readonly disposeMine: () => void;

  get uploadPath(): "gpu" | "cpu" {
    return this.cpuUpload ? "cpu" : "gpu";
  }

  dispose(): void {
    this.disposeMine();
    for (const t of [...this.layerTex, ...this.acc]) t.destroy();
    for (const t of this.luts.values()) t?.destroy();
    this.identityLut?.destroy();
    for (const b of this.params) b.destroy();
    this.ctx.unconfigure();
    this.device.destroy();
  }

  private layer(i: number): GPUTexture {
    while (this.layerTex.length <= i) {
      this.layerTex.push(
        this.device.createTexture({
          size: this.size,
          format: "rgba8unorm",
          usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
        }),
      );
    }
    return this.layerTex[i]!;
  }

  private param(i: number): GPUBuffer {
    while (this.params.length <= i) {
      this.params.push(this.device.createBuffer({ size: LAYER_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
    }
    return this.params[i]!;
  }

  /** Bind groups by the objects they bind; cleared whenever a texture they use goes. */
  private binds = new Map<string, GPUBindGroup>();
  private ids = new WeakMap<object, number>();
  private nextId = 1;

  private idOf(o: object): number {
    let id = this.ids.get(o);
    if (!id) this.ids.set(o, (id = this.nextId++));
    return id;
  }

  private bind(pipe: GPURenderPipeline, bg: GPUTexture, fg: GPUTexture, params: GPUBuffer, lut: GPUTexture): GPUBindGroup {
    const key = `${this.idOf(pipe)}:${this.idOf(bg)}:${this.idOf(fg)}:${this.idOf(params)}:${this.idOf(lut)}`;
    let g = this.binds.get(key);
    if (!g) {
      if (this.binds.size >= 128) this.binds.clear();
      g = this.makeBind(pipe, bg, fg, params, lut);
      this.binds.set(key, g);
    }
    return g;
  }

  private makeBind(pipe: GPURenderPipeline, bg: GPUTexture, fg: GPUTexture, params: GPUBuffer, lut: GPUTexture): GPUBindGroup {
    return this.device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: bg.createView() },
        { binding: 1, resource: fg.createView() },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: { buffer: params } },
        { binding: 4, resource: lut.createView({ dimension: "3d" }) },
      ],
    });
  }

  private luts = new Map<string, GPUTexture | null>();
  private identityLut: GPUTexture | null = null;

  /** A LUT as a 3D half-float texture (sampled with trilinear filtering), made once per id. */
  private lutTexture(id: string): GPUTexture | null {
    if (!this.luts.has(id)) {
      const src = lutFor(id);
      this.luts.set(id, src ? this.makeLut(src.size, src.data) : null);
    }
    return this.luts.get(id) ?? null;
  }

  private curveLuts = new Map<string, GPUTexture>();

  /** A baked curves + qualifier (+ LUT) texture, kept for the last few looks in use. */
  private curveTexture(layer: Layer): GPUTexture {
    const { curves, qualifier, highlight, lut } = layer;
    const key = JSON.stringify([curves ?? null, qualifier ?? null, !!highlight, lut?.id ?? "", lut?.mix ?? 0]);
    let tex = this.curveLuts.get(key);
    if (!tex) {
      const baked = bakeLook({ curves, qualifier, highlight, lut: lut ? lutFor(lut.id) : null, mix: lut?.mix ?? 0 });
      tex = this.makeLut(baked.size, baked.data);
      this.curveLuts.set(key, tex);
      if (this.curveLuts.size > 16) {
        const [oldest, old] = this.curveLuts.entries().next().value!;
        this.curveLuts.delete(oldest);
        old.destroy();
        this.binds.clear();
      }
    }
    return tex;
  }

  /** Bound when a layer has no LUT (the binding cannot be empty). */
  private noLut(): GPUTexture {
    if (!this.identityLut) {
      const d = new Uint16Array(24);
      for (let i = 0; i < 8; i++) for (let c = 0; c < 3; c++) d[i * 3 + c] = (i >> c) & 1 ? 65535 : 0;
      this.identityLut = this.makeLut(2, d);
    }
    return this.identityLut;
  }

  private makeLut(n: number, data: Uint16Array): GPUTexture {
    const tex = this.device.createTexture({
      size: [n, n, n],
      dimension: "3d",
      format: "rgba16float",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const half = new Uint16Array(n * n * n * 4);
    for (let i = 0; i < n * n * n; i++) {
      for (let c = 0; c < 3; c++) half[i * 4 + c] = toHalf(data[i * 3 + c]! / 65535);
      half[i * 4 + 3] = toHalf(1);
    }
    this.device.queue.writeTexture({ texture: tex }, half, { bytesPerRow: n * 8, rowsPerImage: n }, [n, n, n]);
    return tex;
  }
}

const COMPOSITE_OP: Record<BlendMode, GlobalCompositeOperation> = {
  normal: "source-over",
  screen: "screen",
  multiply: "multiply",
  add: "lighter",
};

/** A rough CSS-filter stand-in for the grade, for the 2D fallback viewer only. */
function cssGrade(g: Grade | undefined): string {
  if (!g) return "none";
  const [exposure, contrast, saturation, temperature, , lift, gamma, gain] = gradeUniform(g) as unknown as number[];
  const bright = 2 ** (exposure! / 2.2) * gain! * (1 + lift!) * gamma! ** 0.5;
  const parts = [`brightness(${bright.toFixed(3)})`, `contrast(${contrast!.toFixed(3)})`, `saturate(${saturation!.toFixed(3)})`];
  if (temperature! > 0) parts.push(`sepia(${(temperature! * 0.4).toFixed(3)})`);
  return parts.join(" ");
}

/** 2D-canvas version of the shader's transform: crop, scale and rotate about the centre, move. */
function drawTransformed(ctx: CanvasRenderingContext2D, image: CanvasImageSource, t: Transform | undefined, w: number, h: number): void {
  if (!t) {
    ctx.drawImage(image, 0, 0, w, h);
    return;
  }
  const [x, y, scale, rot, l, r, top, b] = transformUniform(t) as unknown as number[];
  ctx.save();
  ctx.translate(w * (0.5 + x!), h * (0.5 - y!));
  ctx.rotate(-rot!);
  ctx.scale(scale!, scale!);
  ctx.beginPath();
  ctx.rect(-w / 2 + l! * w, -h / 2 + top! * h, w * (1 - l! - r!), h * (1 - top! - b!));
  ctx.clip();
  ctx.drawImage(image, -w / 2, -h / 2, w, h);
  ctx.restore();
}

class Canvas2dCompositor implements Compositor {
  readonly kind = "2d" as const;
  constructor(private readonly canvas: HTMLCanvasElement) {}

  render(layers: readonly Layer[]): void {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    for (const l of layers) {
      if (l.adjust) continue;
      ctx.globalAlpha = l.opacity;
      ctx.globalCompositeOperation = COMPOSITE_OP[l.blend];
      ctx.filter = cssGrade(l.grade);
      drawTransformed(ctx, l.image, l.transform, this.canvas.width, this.canvas.height);
    }
    ctx.filter = "none";
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  dispose(): void {}
}
