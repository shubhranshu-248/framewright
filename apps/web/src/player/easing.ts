import type { KeyEase } from "@framewright/engine-wasm";

const BACK = 1.70158;

function bounceOut(f: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (f < 1 / d) return n * f * f;
  if (f < 2 / d) return n * (f -= 1.5 / d) * f + 0.75;
  if (f < 2.5 / d) return n * (f -= 2.25 / d) * f + 0.9375;
  return n * (f -= 2.625 / d) * f + 0.984375;
}

/**
 * How far along (0 at the earlier key, 1 at the next) a value is at fraction
 * `f` of the time between two keys. "back" overshoots past 1 before settling.
 */
export function eased(ease: KeyEase | undefined, f: number): number {
  const x = Math.min(1, Math.max(0, f));
  switch (ease) {
    case "in":
      return x * x * x;
    case "out":
      return 1 - (1 - x) ** 3;
    case "in-out":
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
    case "back":
      return 1 + (BACK + 1) * (x - 1) ** 3 + BACK * (x - 1) ** 2;
    case "bounce":
      return bounceOut(x);
    case "hold":
      return x < 1 ? 0 : 1;
    default:
      return x;
  }
}

/** Menu labels for each easing, in the engine's order. */
export const EASE_LABELS: Record<KeyEase, string> = {
  linear: "Linear",
  in: "Ease in",
  out: "Ease out",
  "in-out": "Ease in and out",
  back: "Overshoot",
  bounce: "Bounce",
  hold: "Hold",
};
