import { describe, expect, it } from "vitest";
import { KEY_OUT_BLACK, KEY_OUT_WHITE } from "@framewright/engine-wasm";
import { lumaKeyAlpha, lumaKeyUniform } from "./compositor";

describe("luma key", () => {
  it("passes values to the shader in 0..1 with an on flag", () => {
    expect(Array.from(lumaKeyUniform(undefined))).toEqual([0, 0, 0, 0]);
    expect(Array.from(lumaKeyUniform({ low: 100, high: 900, softness: 50 })).map((v) => +v.toFixed(3))).toEqual([0.1, 0.9, 0.05, 1]);
  });

  it("keys out black and keeps bright parts", () => {
    expect(lumaKeyAlpha([0, 0, 0], KEY_OUT_BLACK)).toBe(0);
    expect(lumaKeyAlpha([1, 0.6, 0.2], KEY_OUT_BLACK)).toBe(1);
    const dim = lumaKeyAlpha([0.05, 0.05, 0.05], KEY_OUT_BLACK);
    expect(dim).toBeGreaterThan(0);
    expect(dim).toBeLessThan(1);
  });

  it("keys out white and keeps dark ink", () => {
    expect(lumaKeyAlpha([1, 1, 1], KEY_OUT_WHITE)).toBe(0);
    expect(lumaKeyAlpha([0.1, 0.1, 0.3], KEY_OUT_WHITE)).toBe(1);
  });

  it("cuts hard with no softness", () => {
    const k = { low: 500, high: 1000, softness: 0 };
    expect(lumaKeyAlpha([0.49, 0.49, 0.49], k)).toBe(0);
    expect(lumaKeyAlpha([0.51, 0.51, 0.51], k)).toBe(1);
  });
});
