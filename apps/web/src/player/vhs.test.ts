import { describe, expect, it } from "vitest";
import { NO_EFFECTS } from "@framewright/engine-wasm";
import { grainUniform, layerUniform } from "./compositor";

describe("VHS look", () => {
  const base = { opacity: 1, blend: "normal" as const, time: 2 };
  it("goes in fx3.z as 0..1", () => {
    const f = new Float32Array(layerUniform({ ...base, effects: { ...NO_EFFECTS, vhs: 500 } }, 0, 0));
    expect(f[344 / 4]).toBeCloseTo(0.5);
  });
  it("is off by default", () => {
    const f = new Float32Array(layerUniform({ ...base, effects: { ...NO_EFFECTS } }, 0, 0));
    expect(f[344 / 4]).toBe(0);
  });
  it("gets a moving seed even without grain", () => {
    const a = grainUniform({ ...NO_EFFECTS, vhs: 400 }, 1);
    const b = grainUniform({ ...NO_EFFECTS, vhs: 400 }, 1.5);
    expect(a[0]).toBe(0);
    expect(a[1]).toBeGreaterThan(0);
    expect(a[1]).not.toBe(b[1]);
    expect(grainUniform({ ...NO_EFFECTS }, 1)[1]).toBe(0);
  });
});
