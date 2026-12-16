import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { layerUniform, sketchTone } from "./compositor";

describe("sketch effect", () => {
  it("goes in fx5.w as 0..1", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, sketch: 700 } }, 0, 0));
    expect(f[380 / 4]).toBeCloseTo(0.7);
  });
  it("leaves flat bright areas as white paper", () => {
    expect(sketchTone(0, 1)).toBe(1);
  });
  it("draws dark strokes on edges and shades dark parts lightly", () => {
    expect(sketchTone(0.5, 1)).toBeLessThan(0.2);
    expect(sketchTone(0, 0)).toBeCloseTo(0.75);
  });
});
