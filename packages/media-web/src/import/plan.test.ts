import { describe, expect, it } from "vitest";
import { thumbnailTimes } from "./thumbnails";
import { proxyFrameRate } from "./proxy";

describe("thumbnail times", () => {
  it("samples the middle of equal slices", () => {
    expect(thumbnailTimes(10, 1)).toEqual([5]);
    expect(thumbnailTimes(12, 4)).toEqual([1.5, 4.5, 7.5, 10.5]);
  });
  it("returns nothing for empty or unknown durations", () => {
    expect(thumbnailTimes(0, 3)).toEqual([]);
    expect(thumbnailTimes(Number.NaN, 3)).toEqual([]);
    expect(thumbnailTimes(5, 0)).toEqual([]);
  });
});

describe("proxy frame rate", () => {
  it("rounds to whole frames and caps at 60", () => {
    expect(proxyFrameRate(29.97)).toBe(30);
    expect(proxyFrameRate(23.976)).toBe(24);
    expect(proxyFrameRate(119.88)).toBe(60);
    expect(proxyFrameRate(0)).toBe(30);
  });
});
