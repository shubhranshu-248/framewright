import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { glitchHash, glitchTearAt, grainUniform, layerUniform } from "./compositor";

const seeds = Array.from({ length: 200 }, (_, i) => (i + 1) * 0.618);
const glitchy = (amount: number) => seeds.filter((s) => Array.from({ length: 48 }, (_, k) => glitchTearAt(amount, k / 48, s)).some((v) => v !== 0)).length;

describe("glitch effect", () => {
  it("goes in fx4.z and moves the seed", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, glitch: 500 } }, 0, 0));
    expect(f[360 / 4]).toBeCloseTo(0.5);
    expect(grainUniform({ ...NO_EFFECTS, glitch: 500 }, 1)[1]).toBeGreaterThan(0);
  });
  it("is off at 0", () => {
    expect(glitchy(0)).toBe(0);
  });
  it("tears some frames, and more of them with more amount", () => {
    const low = glitchy(200);
    const high = glitchy(1000);
    expect(low).toBeGreaterThan(0);
    expect(low).toBeLessThan(seeds.length);
    expect(high).toBeGreaterThan(low);
  });
  it("shifts at most a tenth of the width", () => {
    for (const s of seeds) for (let k = 0; k < 48; k++) expect(Math.abs(glitchTearAt(1000, k / 48, s))).toBeLessThanOrEqual(0.1);
  });
});

describe("glitch hash", () => {
  it("spreads over 0..1", () => {
    const v = Array.from({ length: 1000 }, (_, i) => glitchHash(i));
    expect(Math.min(...v)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...v)).toBeLessThanOrEqual(1);
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });
});
