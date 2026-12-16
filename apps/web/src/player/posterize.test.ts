import { describe, expect, it } from "vitest";
import { NO_EFFECTS } from "@framewright/engine-wasm";
import { layerUniform, posterLevels } from "./compositor";

describe("posterize", () => {
  it("is off at 0 and leaves fewer levels as it rises", () => {
    expect(posterLevels(0)).toBe(0);
    expect(posterLevels(1)).toBe(24);
    expect(posterLevels(500)).toBeGreaterThan(posterLevels(1000));
    expect(posterLevels(1000)).toBe(3);
    expect(posterLevels(5000)).toBe(3);
  });

  it("reaches the shader in fx3.y", () => {
    const buf = layerUniform({ opacity: 1, blend: "normal", effects: { ...NO_EFFECTS, posterize: 1000 } } as never, 0, 2);
    expect(new Float32Array(buf)[340 / 4]).toBe(3);
    const off = layerUniform({ opacity: 1, blend: "normal", effects: NO_EFFECTS } as never, 0, 2);
    expect(new Float32Array(off)[340 / 4]).toBe(0);
  });
});
