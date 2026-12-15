import type { Transform } from "@framewright/engine-wasm";

/**
 * Handheld camera shake: a smooth wobble made of a few sines at unrelated
 * rates, so it never visibly repeats, plus a slight zoom so the moving
 * edges stay out of the frame. `amount` is 0..1000; `t` is seconds into
 * the clip, so the same frame always shakes the same way (viewer and
 * export match).
 */
export function shakeAt(amount: number, t: number): { x: number; y: number; rotation: number; zoom: number } {
  if (amount <= 0) return { x: 0, y: 0, rotation: 0, zoom: 1 };
  const a = Math.min(1000, amount) / 1000;
  const wave = (phase: number) => 0.55 * Math.sin(2 * Math.PI * (1.3 * t + phase)) + 0.3 * Math.sin(2 * Math.PI * (2.9 * t + phase * 1.7)) + 0.15 * Math.sin(2 * Math.PI * (6.1 * t + phase * 2.3));
  return {
    // Thousandths of the frame (y up) and tenths of a degree, like Transform.
    x: 25 * a * wave(0.11),
    y: 25 * a * wave(0.47),
    rotation: 15 * a * wave(0.83),
    zoom: 1 + 0.07 * a,
  };
}

/** `t` with the shake of `amount` applied on top. */
export function shaken(t: Transform, amount: number, secs: number): Transform {
  if (amount <= 0) return t;
  const s = shakeAt(amount, secs);
  return { ...t, x: t.x + s.x, y: t.y + s.y, rotation: t.rotation + s.rotation, scale: t.scale * s.zoom };
}
