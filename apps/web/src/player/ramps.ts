/**
 * Speed ramp shapes. Each is a run of speed factors, one per equal share of
 * the clip's media; enough steps that the change reads as a smooth ramp.
 */
export interface Ramp {
  id: string;
  label: string;
  shape: readonly number[];
}

const STEPS = 12;
/** 0 at the first step, 1 at the last. */
const u = (i: number) => i / (STEPS - 1);
/** Smooth 0..1..0 bump peaking in the middle. */
const bump = (i: number) => Math.sin(Math.PI * u(i)) ** 2;
const ease = (i: number) => (1 - Math.cos(Math.PI * u(i))) / 2;
const steps = (f: (i: number) => number) => Array.from({ length: STEPS }, (_, i) => +f(i).toFixed(3));

export const RAMPS: readonly Ramp[] = [
  { id: "fast-middle", label: "Fast in the middle (×4)", shape: steps((i) => 1 + 3 * bump(i)) },
  { id: "slow-middle", label: "Slow motion in the middle (×0.25)", shape: steps((i) => 1 / (1 + 3 * bump(i))) },
  { id: "speed-up", label: "Speed up (to ×4)", shape: steps((i) => 1 + 3 * ease(i)) },
  { id: "slow-down", label: "Slow down (to ×0.25)", shape: steps((i) => 1 / (1 + 3 * ease(i))) },
];

/** The ramp's speeds in thousandths for a clip now at `base` thousandths, kept to 10%..1000%. */
export function rampSpeeds(ramp: Ramp, base: number): number[] {
  return ramp.shape.map((f) => Math.min(10_000, Math.max(100, Math.round(base * f))));
}
