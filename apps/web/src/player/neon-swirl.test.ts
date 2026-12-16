import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { layerUniform, neonGlow, swirlAt, swirlTurn } from "./compositor";

describe("neon edges and swirl", () => {
  it("go in fx6.z and fx6.w", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, neonEdges: 500, swirl: 500 } }, 0, 0));
    expect(f[392 / 4]).toBeCloseTo(0.5);
    expect(f[396 / 4]).toBeCloseTo(Math.PI);
  });
  it("neon glows only on edges", () => {
    expect(neonGlow(0.02)).toBe(0);
    expect(neonGlow(0.6)).toBe(1);
  });
  it("swirl turns the middle and leaves the edges alone", () => {
    const [x, y] = swirlAt(Math.PI, 0.55, 0.5, 16 / 9);
    expect(Math.hypot(x - 0.55, y - 0.5)).toBeGreaterThan(0.01);
    expect(swirlAt(Math.PI, 0.05, 0.05, 16 / 9)[0]).toBeCloseTo(0.05);
    expect(swirlAt(0, 0.55, 0.5, 16 / 9)[0]).toBeCloseTo(0.55);
    expect(swirlTurn(0)).toBe(0);
  });
});
