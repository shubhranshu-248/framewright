import { describe, expect, it } from "vitest";
import { STRAIGHT_CURVES, type ClipCurves } from "@framewright/engine-wasm";
import { applyCurves, bakeCurves, curveFn, curvesIdentity } from "./curves";

describe("tone curves", () => {
  it("is the straight line with no points", () => {
    expect(curveFn([])(0.3)).toBe(0.3);
    expect(curvesIdentity(STRAIGHT_CURVES)).toBe(true);
  });

  it("passes through its points and never overshoots between them", () => {
    const f = curveFn([
      [0, 0],
      [250, 150],
      [750, 850],
      [1000, 1000],
    ]);
    expect(f(0.25)).toBeCloseTo(0.15, 6);
    expect(f(0.75)).toBeCloseTo(0.85, 6);
    for (let x = 0; x < 1; x += 0.01) expect(f(x + 0.01)).toBeGreaterThanOrEqual(f(x) - 1e-9);
  });

  it("holds flat beyond its end points", () => {
    const f = curveFn([
      [200, 100],
      [800, 900],
    ]);
    expect(f(0)).toBeCloseTo(0.1, 6);
    expect(f(1)).toBeCloseTo(0.9, 6);
  });

  it("applies each channel then the master", () => {
    const c: ClipCurves = { ...STRAIGHT_CURVES, red: [[0, 0], [1000, 500]], master: [[0, 0], [1000, 500]] };
    const [r, g] = applyCurves([1, 1, 1], c);
    expect(r).toBeCloseTo(0.25, 6);
    expect(g).toBeCloseTo(0.5, 6);
  });

  it("bakes into a LUT and blends a LUT after the curves", () => {
    const c: ClipCurves = { ...STRAIGHT_CURVES, master: [[0, 1000], [1000, 0]] }; // invert
    const baked = bakeCurves(c, null, 0, 5);
    expect(baked.data[0]).toBe(65535); // black became white
    // An identity 2-point LUT at full mix changes nothing.
    const id = new Uint16Array(24);
    for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) id[i * 3 + k] = (i >> k) & 1 ? 65535 : 0;
    const both = bakeCurves(c, { size: 2, data: id }, 1, 5);
    expect(Array.from(both.data)).toEqual(Array.from(baked.data));
  });
});
