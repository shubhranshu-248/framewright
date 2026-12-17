/**
 * Skimming a clip in the media pool: moving the pointer across its picture
 * shows the frame at that point of the file, left edge = start, right edge =
 * end, as in Final Cut and Premiere's hover scrub.
 */

/** Seconds into a file of `secs` length for a pointer at `x` across a box from `left` of `width` pixels. */
export function skimTime(x: number, left: number, width: number, secs: number): number {
  if (!(width > 0) || !(secs > 0)) return 0;
  const f = Math.max(0, Math.min(1, (x - left) / width));
  return f * secs;
}

/** Where the skim line sits across the picture, 0..1. */
export function skimFraction(at: number, secs: number): number {
  return secs > 0 ? Math.max(0, Math.min(1, at / secs)) : 0;
}
