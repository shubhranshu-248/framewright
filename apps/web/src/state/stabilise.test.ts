import { describe, expect, it } from "vitest";
import { corrections, MAX_ZOOM, shiftBetween, smoothed } from "./stabilise";
import type { Frame } from "./mask-track";

/** A smooth textured scene sampled with its origin at (ox, oy) (sub-pixel allowed). */
function view(ox: number, oy: number, w = 160, h = 90): Frame {
  const luma = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x + ox;
      const v = y + oy;
      luma[y * w + x] = 128 + 50 * Math.sin(u * 0.31) * Math.cos(v * 0.23) + 30 * Math.sin(u * 0.07 + v * 0.11);
    }
  }
  return { w, h, luma };
}

describe("stabilise", () => {
  it("measures how far the picture moved, to a fraction of a pixel", () => {
    // The camera moves left 5.5 px and up 3 px, so the picture moves right and down.
    const s = shiftBetween(view(0, 0), view(-5.5, -3));
    expect(s.dx).toBeCloseTo(5.5, 0);
    expect(Math.abs(s.dx - 5.5)).toBeLessThan(0.3);
    expect(s.dy).toBeCloseTo(3, 0);
  });

  it("smooths a shaky path and enlarges just enough", () => {
    const path = Array.from({ length: 60 }, (_, i) => ({ x: i * 0.002 + (i % 2 ? 0.01 : -0.01), y: 0 }));
    const { dx, zoom } = corrections(path, "smooth");
    // The steady path keeps the slow pan and drops the shake.
    const steady = path.map((p, i) => p.x + dx[i]!);
    for (let i = 10; i < 50; i++) expect(Math.abs(steady[i]! - i * 0.002)).toBeLessThan(0.002);
    expect(zoom).toBeGreaterThan(1);
    expect(zoom).toBeLessThan(1.05);
  });

  it("holds a tripod shot still and never zooms past the limit", () => {
    const path = Array.from({ length: 20 }, (_, i) => ({ x: i * 0.05, y: 0 }));
    const { dx, zoom } = corrections(path, "tripod");
    expect(zoom).toBeCloseTo(MAX_ZOOM, 5);
    expect(Math.max(...dx.map(Math.abs))).toBeLessThanOrEqual((1 - 1 / MAX_ZOOM) / 2 + 1e-9);
  });

  it("smoothing keeps a constant", () => {
    expect(smoothed([2, 2, 2, 2], 3)).toEqual([2, 2, 2, 2]);
  });
});
