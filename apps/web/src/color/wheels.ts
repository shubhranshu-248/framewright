import type { Grade } from "@framewright/engine-wasm";

export type WheelId = "lift" | "gamma" | "gain" | "offset";

export interface WheelDef {
  id: WheelId;
  label: string;
  x: keyof Grade;
  y: keyof Grade;
  /** The wheel's master value (the ring slider under it). */
  master: keyof Grade;
  /** Shown master value = stored / 1000. */
  step: number;
}

export const WHEELS: readonly WheelDef[] = [
  { id: "lift", label: "Lift", x: "liftX", y: "liftY", master: "lift", step: 5 },
  { id: "gamma", label: "Gamma", x: "gammaX", y: "gammaY", master: "gamma", step: 10 },
  { id: "gain", label: "Gain", x: "gainX", y: "gainY", master: "gain", step: 10 },
  { id: "offset", label: "Offset", x: "offsetX", y: "offsetY", master: "offset", step: 5 },
];

/** Puck travel, in thousandths: the disc's radius. */
export const WHEEL_RADIUS = 1000;

/**
 * A pointer position on a wheel (pixels from its centre, y down) as a puck
 * position in thousandths (y up), kept inside the disc.
 */
export function puckFromPointer(dx: number, dy: number, radiusPx: number): [number, number] {
  if (radiusPx <= 0) return [0, 0];
  let x = (dx / radiusPx) * WHEEL_RADIUS;
  let y = (-dy / radiusPx) * WHEEL_RADIUS;
  const len = Math.hypot(x, y);
  if (len > WHEEL_RADIUS) {
    x = (x / len) * WHEEL_RADIUS;
    y = (y / len) * WHEEL_RADIUS;
  }
  return [Math.round(x) || 0, Math.round(y) || 0];
}

/** Nudges a puck by a step (arrow keys), staying inside the disc. */
export function nudge(x: number, y: number, dx: number, dy: number): [number, number] {
  return puckFromPointer(x + dx, -(y + dy), WHEEL_RADIUS);
}

/** The hue a puck points at, in degrees (red 0, green 120, blue 240), and how far out it is, 0..1. */
export function puckHue(x: number, y: number): { hue: number; amount: number } {
  const amount = Math.min(1, Math.hypot(x, y) / WHEEL_RADIUS);
  const hue = amount === 0 ? 0 : ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { hue, amount };
}

/** The RGB (0..255) a wheel shows at a point, x and y in -1..1 (y up); null outside the disc. */
export function wheelPixel(x: number, y: number): [number, number, number] | null {
  const r = Math.hypot(x, y);
  if (r > 1) return null;
  const hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const sat = 0.7 * r;
  const light = 0.14 + 0.36 * r;
  // HSL to RGB.
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const h = hue / 60;
  const xx = c * (1 - Math.abs((h % 2) - 1));
  const [r1, g1, b1] = h < 1 ? [c, xx, 0] : h < 2 ? [xx, c, 0] : h < 3 ? [0, c, xx] : h < 4 ? [0, xx, c] : h < 5 ? [xx, 0, c] : [c, 0, xx];
  const m = light - c / 2;
  return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)];
}

let ring: string | null = null;
/** The wheel's disc as a PNG data URL, drawn once (a CSS conic gradient leaves a visible seam in some browsers). */
export function wheelImage(size = 160): string {
  if (ring) return ring;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(size, size);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = ((px + 0.5) / size) * 2 - 1;
      const y = 1 - ((py + 0.5) / size) * 2;
      const rgb = wheelPixel(x, y);
      const o = (py * size + px) * 4;
      if (!rgb) continue;
      img.data[o] = rgb[0];
      img.data[o + 1] = rgb[1];
      img.data[o + 2] = rgb[2];
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ring = canvas.toDataURL("image/png");
  return ring;
}

/** Whether any wheel or the offset master moves away from neutral. */
export function wheelsTouched(g: Grade): boolean {
  return WHEELS.some((w) => g[w.x] !== 0 || g[w.y] !== 0) || g.offset !== 0;
}
