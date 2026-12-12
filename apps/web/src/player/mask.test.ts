import { describe, expect, it } from "vitest";
import { DEFAULT_MASK, type ClipMask } from "@framewright/engine-wasm";
import { maskAt, maskUniform } from "./compositor";

const rect: ClipMask = { shape: "rect", x: 500, y: 500, width: 500, height: 500, feather: 0, invert: false };
const wide = 9 / 16;

describe("shape masks", () => {
  it("keeps the inside of a rectangle and drops the outside", () => {
    expect(maskAt([0.5, 0.5], rect, wide)).toBe(1);
    expect(maskAt([0.74, 0.74], rect, wide)).toBe(1);
    expect(maskAt([0.76, 0.5], rect, wide)).toBe(0);
    expect(maskAt([0.5, 0.2], rect, wide)).toBe(0);
  });

  it("feathers inward from the edge", () => {
    const soft = { ...rect, feather: 100 };
    expect(maskAt([0.75, 0.5], soft, wide)).toBeCloseTo(0, 5);
    expect(maskAt([0.7, 0.5], soft, wide)).toBeCloseTo(0.5, 5);
    expect(maskAt([0.6, 0.5], soft, wide)).toBe(1);
  });

  it("rounds an ellipse and can be inverted", () => {
    const oval = { ...rect, shape: "ellipse" as const };
    expect(maskAt([0.5, 0.5], oval, wide)).toBe(1);
    // The rectangle's corner is outside the ellipse.
    expect(maskAt([0.74, 0.74], oval, wide)).toBe(0);
    expect(maskAt([0.74, 0.74], { ...oval, invert: true }, wide)).toBe(1);
  });

  it("is off in the shader when unset", () => {
    expect(Array.from(maskUniform(undefined))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(maskUniform(DEFAULT_MASK)[4]).toBe(1);
  });
});
