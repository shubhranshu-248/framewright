import { describe, expect, it } from "vitest";
import { holdPeak, levelColour, meterFraction } from "./levels";

describe("levels", () => {
  it("maps dBFS onto the meter", () => {
    expect(meterFraction(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(meterFraction(-27)).toBeCloseTo(0.5);
    expect(meterFraction(10)).toBe(1);
  });

  it("goes amber then red towards clipping", () => {
    expect(levelColour(-30)).toBe("#46a758");
    expect(levelColour(-10)).toBe("#f0a63a");
    expect(levelColour(-1)).toBe("#e5484d");
  });

  it("holds a peak for a moment, then lets it fall", () => {
    const h = holdPeak(undefined, -6, 0);
    expect(holdPeak(h, -20, 1000)).toBe(h);
    expect(holdPeak(h, -3, 1000)).toEqual({ db: -3, at: 1000 });
    expect(holdPeak(h, -20, 1600)).toEqual({ db: -20, at: 1600 });
  });
});
