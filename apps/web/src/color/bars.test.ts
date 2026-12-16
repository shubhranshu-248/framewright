import { describe, expect, it } from "vitest";
import { insideBars, samplesOf, statsOf } from "./auto-grade";

/** A w x h frame of `fill`, with black bars `bar` px thick top and bottom (or left and right). */
function frame(w: number, h: number, fill: number, bar: number, sides = false): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inBar = sides ? x < bar || x >= w - bar : y < bar || y >= h - bar;
      const v = inBar ? 2 : fill;
      px.set([v, v, v, 255], (y * w + x) * 4);
    }
  return px;
}

describe("black bars in the picture", () => {
  it("finds letterbox bars", () => {
    expect(insideBars(frame(64, 36, 128, 6), 64, 36)).toEqual([0, 6, 64, 30]);
  });
  it("finds pillarbox bars", () => {
    expect(insideBars(frame(108, 192, 128, 30, true), 108, 192)).toEqual([30, 0, 78, 192]);
  });
  it("keeps a frame that is dark all over", () => {
    expect(insideBars(frame(64, 36, 5, 0), 64, 36)).toEqual([0, 0, 64, 36]);
  });
  it("leaves bars out of the measured brightness", () => {
    const withBars = statsOf(samplesOf(frame(64, 36, 128, 8), 4000, 64));
    const clean = statsOf(samplesOf(frame(64, 36, 128, 0), 4000, 64));
    expect(withBars.p10).toBeCloseTo(clean.p10);
    expect(withBars.p50).toBeCloseTo(clean.p50);
  });
  it("reads the whole buffer when the width is not given", () => {
    expect(samplesOf(frame(8, 4, 128, 1), 4000).length).toBe(32);
  });
});
