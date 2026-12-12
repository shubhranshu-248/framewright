import { describe, expect, it } from "vitest";
import { letterCentres, placeOnPath } from "./title-path";

describe("text on a path", () => {
  it("finds each letter's centre from the run widths", () => {
    expect(letterCentres([10, 30, 36])).toEqual([5, 20, 33]);
  });

  it("keeps a straight line straight, centred on the anchor", () => {
    const p = placeOnPath("none", 0, 500, 300, 50, 100, "center", [0, 50, 100]);
    expect(p.map((q) => [q.x, q.y, q.rot])).toEqual([
      [450, 300, 0],
      [500, 300, 0],
      [550, 300, 0],
    ]);
  });

  it("bends an arc up or down, centred on the anchor, the middle letter upright", () => {
    const up = placeOnPath("arc", 100, 500, 300, 50, 200, "center", [0, 100, 200]);
    expect(up[1]!.x).toBeCloseTo(500);
    expect(up[1]!.rot).toBeCloseTo(0);
    expect((up[0]!.y + up[1]!.y) / 2).toBeCloseTo(300);
    // Full bend: half a circle, so the ends point straight down the sides.
    expect(up[0]!.y).toBeGreaterThan(300);
    expect(up[2]!.rot).toBeCloseTo(Math.PI / 2);
    const smile = placeOnPath("arc", -50, 500, 300, 50, 200, "center", [0, 200]);
    expect(smile[0]!.y).toBeLessThan(300);
    expect(smile[1]!.rot).toBeLessThan(0);
  });

  it("puts a ring's letters at the same distance from its centre", () => {
    const ring = placeOnPath("circle", 0, 500, 300, 40, 600, "center", [0, 150, 300, 450, 600]);
    const r = ring.map((q) => Math.hypot(q.x - 500, q.y - 300));
    for (const d of r) expect(d).toBeCloseTo(r[0]!);
    expect(ring[2]!.y).toBeLessThan(300);
  });

  it("waves about the anchor's line", () => {
    const w = placeOnPath("wave", 100, 0, 300, 50, 400, "left", Array.from({ length: 41 }, (_, i) => i * 10));
    expect(Math.max(...w.map((q) => q.y))).toBeGreaterThan(300);
    expect(Math.min(...w.map((q) => q.y))).toBeLessThan(300);
  });
});
