import { describe, expect, it } from "vitest";
import { IDENTITY_TRANSFORM } from "@framewright/engine-wasm";
import { shakeAt, shaken } from "./shake";

describe("camera shake", () => {
  it("does nothing when off", () => {
    expect(shaken(IDENTITY_TRANSFORM, 0, 1.2)).toBe(IDENTITY_TRANSFORM);
  });
  it("stays within its range and zooms in to hide the edges", () => {
    let maxX = 0;
    let moved = 0;
    for (let i = 0; i < 300; i++) {
      const s = shakeAt(1000, i / 30);
      maxX = Math.max(maxX, Math.abs(s.x));
      if (i > 0 && s.x !== shakeAt(1000, (i - 1) / 30).x) moved++;
      expect(Math.abs(s.rotation)).toBeLessThanOrEqual(15);
      expect(s.zoom).toBeCloseTo(1.07);
    }
    expect(maxX).toBeGreaterThan(10);
    expect(maxX).toBeLessThanOrEqual(25);
    expect(moved).toBe(299);
  });
  it("is the same for the same moment and scales with the amount", () => {
    expect(shakeAt(500, 2.5)).toEqual(shakeAt(500, 2.5));
    expect(shakeAt(500, 2.5).x * 2).toBeCloseTo(shakeAt(1000, 2.5).x);
  });
});
