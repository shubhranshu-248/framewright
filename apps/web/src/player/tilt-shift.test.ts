import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { LAYER_BYTES, layerUniform, tiltBlurAt } from "./compositor";

describe("tilt-shift", () => {
  it("goes in fx4.x as 0..1", () => {
    const buf = layerUniform({ opacity: 1, blend: "normal", effects: { ...NO_EFFECTS, tiltShift: 250 } }, 0, 0);
    expect(buf.byteLength).toBe(LAYER_BYTES);
    expect(new Float32Array(buf)[352 / 4]).toBeCloseTo(0.25);
  });
  it("keeps the middle band sharp", () => {
    expect(tiltBlurAt(1000, 0.5)).toBe(0);
    expect(tiltBlurAt(1000, 0.56)).toBe(0);
  });
  it("blurs more towards the top and bottom", () => {
    expect(tiltBlurAt(1000, 0.25)).toBeGreaterThan(0);
    expect(tiltBlurAt(1000, 0.05)).toBeGreaterThan(tiltBlurAt(1000, 0.25));
    expect(tiltBlurAt(1000, 0.05)).toBeCloseTo(tiltBlurAt(1000, 0.95));
    expect(tiltBlurAt(1000, 0)).toBeCloseTo(0.014);
  });
  it("does nothing when off", () => {
    expect(tiltBlurAt(0, 0)).toBe(0);
  });
});
