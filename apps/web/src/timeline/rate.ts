/** Speed limits in thousandths, as the engine allows (10% to 1000%). */
export const SPEED_MIN = 100;
export const SPEED_MAX = 10_000;

/**
 * Rate stretch (8.1): the speed, in thousandths, that makes a clip playing
 * `spanSecs` of media last `durationSecs` on the timeline, within the
 * engine's limits.
 */
export function rateFor(spanSecs: number, durationSecs: number): number {
  if (!(durationSecs > 0)) return SPEED_MAX;
  return Math.max(SPEED_MIN, Math.min(SPEED_MAX, Math.round((spanSecs / durationSecs) * 1000)));
}

/** Shortest and longest a clip playing `spanSecs` of media can be stretched to. */
export function stretchLimits(spanSecs: number): [number, number] {
  return [(spanSecs * 1000) / SPEED_MAX, (spanSecs * 1000) / SPEED_MIN];
}
