import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { LAYER_BYTES, layerUniform, rippleShift } from "./compositor";

describe("ripple effect", () => {
  it("goes in fx6 with the media time as its phase, at the end of a larger block", () => {
    expect(LAYER_BYTES).toBeGreaterThanOrEqual(400);
    const buf = layerUniform({ opacity: 1, blend: "normal", time: 12.5, effects: { ...NO_EFFECTS, ripple: 500 } }, 0, 0);
    expect(buf.byteLength).toBe(LAYER_BYTES);
    const f = new Float32Array(buf);
    expect(f[384 / 4]).toBeCloseTo(0.5);
    expect(f[388 / 4]).toBeCloseTo(12.5);
  });
  it("is still at 0 and moves with time", () => {
    for (const v of rippleShift(0, 0.3, 0.4, 2)) expect(Math.abs(v)).toBe(0);
    expect(rippleShift(1, 0.3, 0.4, 2)).not.toEqual(rippleShift(1, 0.3, 0.4, 2.5));
    const [dx, dy] = rippleShift(1, 0.3, 0.4, 2);
    expect(Math.abs(dx)).toBeLessThanOrEqual(0.009);
    expect(Math.abs(dy)).toBeLessThanOrEqual(0.004);
  });
});
