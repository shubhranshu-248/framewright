import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { cartoonInk, cartoonTone, layerUniform } from "./compositor";

describe("cartoon effect", () => {
  it("goes in fx5.y as 0..1", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, cartoon: 600 } }, 0, 0));
    expect(f[372 / 4]).toBeCloseTo(0.6);
  });
  it("inks only real edges", () => {
    expect(cartoonInk(0.05)).toBe(0);
    expect(cartoonInk(0.5)).toBe(1);
    expect(cartoonInk(0.2)).toBeGreaterThan(0);
  });
  it("flattens tones to a few levels", () => {
    expect(new Set([0.02, 0.1, 0.3, 0.33, 0.55, 0.7, 0.9, 1].map(cartoonTone)).size).toBeLessThanOrEqual(5);
    expect(cartoonTone(0)).toBe(0);
    expect(cartoonTone(1)).toBe(1);
  });
});
