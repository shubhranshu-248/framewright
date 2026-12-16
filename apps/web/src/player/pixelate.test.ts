import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { layerUniform, pixelBlock } from "./compositor";
import { PIXEL_PEAK, pixelated, transitionMove } from "./resolve";

describe("pixelate effect", () => {
  it("goes in fx5.z as a block size", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, pixelate: 1000 } }, 0, 0));
    expect(f[376 / 4]).toBeCloseTo(0.1);
    expect(pixelBlock(0)).toBe(0);
    expect(pixelBlock(200)).toBeLessThan(pixelBlock(800));
  });
});

describe("pixelate transition", () => {
  it("cuts at the middle", () => {
    expect(transitionMove("pixelate", 0.3)?.opacity).toBe(0);
    expect(transitionMove("pixelate", 0.7)?.opacity).toBe(1);
  });
  it("peaks in the middle and is gone at the ends", () => {
    expect(pixelated(NO_EFFECTS, 0.5).pixelate).toBe(PIXEL_PEAK);
    expect(pixelated(NO_EFFECTS, 0).pixelate).toBe(0);
    expect(pixelated(NO_EFFECTS, 1).pixelate).toBe(0);
    expect(pixelated({ ...NO_EFFECTS, pixelate: 900 }, 0.5).pixelate).toBe(900);
  });
});
