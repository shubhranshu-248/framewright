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

describe("waveform peaks", () => {
  it("keeps the loudest sample of any channel per bucket", async () => {
    const { foldPeaks } = await import("./peaks");
    const out = new Uint8Array(4);
    // 4 samples at 4 Hz with 2 peaks per second: buckets 0 and 1 of second 0.
    foldPeaks(out, [new Float32Array([0.1, -0.5, 0.2, 0]), new Float32Array([0, 0, -1, 0.3])], 4, 0, 2);
    expect([...out]).toEqual([128, 255, 0, 0]);
    // A later block starting at 1 s lands in buckets 2 and 3.
    foldPeaks(out, [new Float32Array([0.25, 0, 0, 0.5])], 4, 1, 2);
    expect([...out]).toEqual([128, 255, 64, 128]);
  });
});
