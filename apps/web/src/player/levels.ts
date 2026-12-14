/** Meter scale, dBFS. */
export const METER_MIN = -60;
export const METER_MAX = 6;

/** Where a level sits on the meter, 0 (bottom) to 1 (top). */
export function meterFraction(db: number): number {
  if (!Number.isFinite(db) || db <= METER_MIN) return 0;
  return Math.min(1, (db - METER_MIN) / (METER_MAX - METER_MIN));
}

/** The colour for a level: green, amber from -12 dBFS, red from -3 dBFS (near clipping). */
export function levelColour(db: number): string {
  if (db >= -3) return "#e5484d";
  if (db >= -12) return "#f0a63a";
  return "#46a758";
}

/** Peak hold: the higher of the new peak and the held one, which falls after `holdMs`. */
export function holdPeak(prev: { db: number; at: number } | undefined, db: number, now: number, holdMs = 1500): { db: number; at: number } {
  if (prev && now - prev.at < holdMs && prev.db >= db) return prev;
  return { db, at: now };
}
