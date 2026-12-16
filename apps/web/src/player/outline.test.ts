import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { LAYER_BYTES, layerUniform, outlined, outlineWidth } from "./compositor";

describe("outline effect", () => {
  it("goes in fx7.x, in a 416-byte block", () => {
    expect(LAYER_BYTES).toBe(416);
    const buf = layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, outline: 1000 } }, 0, 0);
    expect(buf.byteLength).toBe(416);
    expect(new Float32Array(buf)[400 / 4]).toBeCloseTo(0.03);
    expect(outlineWidth(0)).toBe(0);
  });
  it("paints white next to solid parts and leaves solid and empty parts alone", () => {
    expect(outlined([1, 0, 0], 0, 1)).toEqual({ rgb: [1, 1, 1], a: 1 });
    expect(outlined([1, 0, 0], 1, 1)).toEqual({ rgb: [1, 0, 0], a: 1 });
    expect(outlined([0, 0, 0], 0, 0).a).toBe(0);
  });
});
