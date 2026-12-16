import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { flareAt, flareSource, layerUniform } from "./compositor";

describe("lens flare effect", () => {
  it("goes in fx7.w as 0..1", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1, effects: { ...NO_EFFECTS, lensFlare: 650 } }, 0, 0));
    expect(f[412 / 4]).toBeCloseTo(0.65);
    expect(new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1 }, 0, 0))[412 / 4]).toBe(0);
  });
  it("is brightest and warm at the source, faint far away", () => {
    const [x, y] = flareSource(0);
    const at = flareAt(x, y, 16 / 9, 1, 0);
    expect(at[0]).toBeGreaterThan(1);
    expect(at[0]).toBeGreaterThan(at[2]);
    const far = flareAt(0.9, 0.2, 16 / 9, 1, 0);
    expect(Math.max(...far)).toBeLessThan(0.05);
  });
  it("streaks sideways through the source", () => {
    const [x, y] = flareSource(0);
    expect(flareAt(x + 0.3, y, 16 / 9, 1, 0)[0]).toBeGreaterThan(flareAt(x, y + 0.3, 16 / 9, 1, 0)[0] * 3);
  });
  it("puts a ghost on the line through the middle", () => {
    const [x, y] = flareSource(0);
    const gx = x + (0.5 - x) * 2.45;
    const gy = y + (0.5 - y) * 2.45;
    expect(flareAt(gx, gy, 16 / 9, 1, 0)[2]).toBeGreaterThan(0.1);
    expect(flareAt(gx, gy, 16 / 9, 0, 0)).toEqual([0, 0, 0]);
  });
  it("drifts slowly with time", () => {
    const a = flareSource(0);
    const b = flareSource(1);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.03);
    expect(a).not.toEqual(b);
  });
});
