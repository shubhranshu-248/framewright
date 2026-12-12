import { describe, expect, it } from "vitest";
import { STRAIGHT_CURVES } from "@framewright/engine-wasm";
import { applyHueCurves, bakeLook, curvesIdentity, FLAT_HUE, hueCurveFn, hueCurvesIdentity } from "./curves";
import { rgbToHsv } from "./qualifier";

const curves = (extra: object) => ({ ...STRAIGHT_CURVES, ...extra });

describe("hue-vs curves", () => {
  it("are flat until bent, and wrap across red", () => {
    expect(hueCurveFn(undefined)(0.3)).toBe(0.5);
    const f = hueCurveFn([
      [100, 800],
      [500, 500],
      [900, 800],
    ]);
    expect(f(0.1)).toBeCloseTo(0.8);
    expect(f(0)).toBeCloseTo(0.8, 1);
    expect(f(1)).toBeCloseTo(f(0));
    expect(f(0.5)).toBeCloseTo(0.5);
  });

  it("handle points at both ends of the hue range", () => {
    const f = hueCurveFn([
      [0, 500],
      [333, 0],
      [1000, 500],
    ]);
    for (let h = 0; h <= 1; h += 0.05) expect(Number.isFinite(f(h))).toBe(true);
    expect(f(0.333)).toBeCloseTo(0);
  });

  it("pulling one handle of the starting line leaves far colours alone", () => {
    const pts = FLAT_HUE.map(([x, y]) => [x, x === 333 ? 0 : y] as [number, number]);
    const c = curves({ hueSat: pts });
    expect(rgbToHsv(applyHueCurves([0.1, 0.8, 0.1], c))[1]).toBeLessThan(0.01);
    const blue = applyHueCurves([0.1, 0.1, 0.9], c);
    expect(rgbToHsv(blue)[1]).toBeCloseTo(rgbToHsv([0.1, 0.1, 0.9])[1], 2);
    const red = applyHueCurves([0.9, 0.1, 0.1], c);
    expect(red[1]).toBeCloseTo(0.1, 2);
  });

  it("count towards identity checks", () => {
    expect(curvesIdentity(STRAIGHT_CURVES)).toBe(true);
    expect(hueCurvesIdentity(curves({ hueSat: [[0, 400], [1000, 400]] }))).toBe(false);
    expect(curvesIdentity(curves({ hueSat: [[0, 400], [1000, 400]] }))).toBe(false);
  });

  it("hue vs sat greys out one colour and leaves the others", () => {
    // Pull saturation to 0 around green (hue 120 = 333).
    const c = curves({ hueSat: [[0, 500], [233, 500], [333, 0], [433, 500], [1000, 500]] });
    const green = applyHueCurves([0.1, 0.8, 0.1], c);
    expect(rgbToHsv(green)[1]).toBeLessThan(0.05);
    const red = applyHueCurves([0.8, 0.1, 0.1], c);
    expect(red[0]).toBeCloseTo(0.8);
    expect(red[1]).toBeCloseTo(0.1);
  });

  it("hue vs hue turns one colour and hue vs lum darkens it", () => {
    const turn = curves({ hueHue: [[0, 500], [500, 500], [667, 583], [833, 500]] }); // blues towards magenta
    const [h] = rgbToHsv(applyHueCurves([0.1, 0.1, 0.9], turn));
    expect(h).toBeGreaterThan(250);
    const dark = curves({ hueLum: [[0, 250], [1000, 250]] });
    expect(Math.max(...applyHueCurves([0.9, 0.2, 0.2], dark))).toBeLessThan(0.6);
  });

  it("never touches greys", () => {
    const all = curves({ hueHue: [[0, 900], [1000, 900]], hueSat: [[0, 1000], [1000, 1000]], hueLum: [[0, 0], [1000, 0]] });
    expect(applyHueCurves([0.4, 0.4, 0.4], all)).toEqual([0.4, 0.4, 0.4]);
  });

  it("bake into the look LUT", () => {
    const lut = bakeLook({ curves: curves({ hueSat: [[0, 0], [1000, 0]] }) }, 5);
    // Corner r=1,g=0,b=0 (pure red) comes out grey.
    const i = (4 + 0 + 0) * 3;
    expect(lut.data[i]).toBe(lut.data[i + 1]);
    expect(lut.data[i + 1]).toBe(lut.data[i + 2]);
  });
});
