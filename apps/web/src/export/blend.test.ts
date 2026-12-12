import { describe, expect, it } from "vitest";
import { blendWeight } from "./render";

describe("frame blending", () => {
  it("mixes in the next frame by how far between the two frames we are", () => {
    expect(blendWeight(1, 1.04, 1, 0.25)).toBe(0);
    expect(blendWeight(1, 1.04, 1.01, 0.25)).toBeCloseTo(0.25);
    expect(blendWeight(1, 1.04, 1.03, 0.25)).toBeCloseTo(0.75);
    expect(blendWeight(1, 1.04, 2, 0.25)).toBe(1);
  });
  it("leaves normal and fast clips, and odd frames, alone", () => {
    expect(blendWeight(1, 1.04, 1.02, 1)).toBe(0);
    expect(blendWeight(1, 1.04, 1.02, 2)).toBe(0);
    expect(blendWeight(1, 1, 1, 0.5)).toBe(0);
  });
});
