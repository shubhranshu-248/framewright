import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { LAYER_BYTES, layerUniform, zoomBlurReach } from "./compositor";

describe("zoom blur effect", () => {
  it("goes in fx5.x, at the end of a larger layer block", () => {
    expect(LAYER_BYTES).toBeGreaterThanOrEqual(384);
    const buf = layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, zoomBlur: 1000 } }, 0, 0);
    expect(buf.byteLength).toBe(LAYER_BYTES);
    expect(new Float32Array(buf)[368 / 4]).toBeCloseTo(0.25);
  });
  it("is off at 0 and grows with amount", () => {
    expect(zoomBlurReach(0)).toBe(0);
    expect(zoomBlurReach(500)).toBeLessThan(zoomBlurReach(1000));
    expect(zoomBlurReach(4000)).toBe(zoomBlurReach(1000));
  });
});
