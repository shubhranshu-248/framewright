import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { layerUniform, shadowed } from "./compositor";

describe("drop shadow effect", () => {
  it("goes in fx7.y as 0..1", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, dropShadow: 500 } }, 0, 0));
    expect(f[404 / 4]).toBeCloseTo(0.5);
  });
  it("darkens only see-through parts near the picture", () => {
    const s = shadowed([1, 1, 1], 0, 1, 1);
    expect(s.a).toBeCloseTo(0.75);
    expect(s.rgb).toEqual([0, 0, 0]);
    expect(shadowed([1, 0, 0], 1, 1, 1)).toEqual({ rgb: [1, 0, 0], a: 1 });
    expect(shadowed([1, 1, 1], 0, 0, 1).a).toBe(0);
  });
});
