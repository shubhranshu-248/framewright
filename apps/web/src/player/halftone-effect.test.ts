import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { halftoneCell, halftoneInk, layerUniform } from "./compositor";

describe("halftone effect", () => {
  it("goes in fx4.w as a cell size", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, halftone: 500 } }, 0, 0));
    expect(f[364 / 4]).toBeCloseTo(halftoneCell(500));
    expect(halftoneCell(0)).toBe(0);
  });
  it("makes bigger cells with more amount", () => {
    expect(halftoneCell(1000)).toBeGreaterThan(halftoneCell(100));
    expect(halftoneCell(5000)).toBeCloseTo(halftoneCell(1000));
  });
  it("leaves white uninked and fills black", () => {
    expect(halftoneInk(1, 0)).toBe(0);
    expect(halftoneInk(0, 0.7)).toBe(1);
    expect(halftoneInk(0.5, 0.45)).toBe(1);
    expect(halftoneInk(0.9, 0.45)).toBe(0);
  });
});
