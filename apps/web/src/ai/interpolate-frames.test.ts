import { describe, expect, it } from "vitest";
import { fromPaddedPlanar, padUp, toPaddedPlanar } from "./interpolate-frames";

describe("frame interpolation padding", () => {
  it("rounds sizes up to the model's multiple", () => {
    expect(padUp(1920)).toBe(1920);
    expect(padUp(1080)).toBe(1088);
    expect(padUp(1)).toBe(32);
    expect(padUp(0)).toBe(32);
  });

  it("repeats the last row and column, and crops back exactly", () => {
    const w = 3;
    const h = 2;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) rgba.set([i * 10, i * 20, 255 - i, 255], i * 4);
    const W = 5;
    const H = 4;
    const p = toPaddedPlanar(rgba, w, h, W, H);
    const n = W * H;
    // Bottom-right padding takes the last real pixel (index 5).
    expect(Math.round(p[(H - 1) * W + (W - 1)]! * 255)).toBe(50);
    expect(Math.round(p[n + (H - 1) * W + (W - 1)]! * 255)).toBe(100);
    // A padded column on the first row takes that row's last pixel (index 2).
    expect(Math.round(p[4]! * 255)).toBe(20);
    expect(Array.from(fromPaddedPlanar(p, W, H, w, h))).toEqual(Array.from(rgba));
  });
});
