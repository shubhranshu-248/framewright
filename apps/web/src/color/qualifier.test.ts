import { describe, expect, it } from "vitest";
import { DEFAULT_QUALIFIER, type ClipQualifier } from "@framewright/engine-wasm";
import { applyQualifier, hsvToRgb, rgbToHsv, selection } from "./qualifier";
import { bakeLook, bakeCurves } from "./curves";

const SKY: ClipQualifier = { ...DEFAULT_QUALIFIER, hue: 210, hueWidth: 25, soft: 0, sat: 1500 };
const blue = hsvToRgb(210, 0.6, 0.8);
const green = hsvToRgb(110, 0.6, 0.6);
const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 4));

describe("HSL qualifier", () => {
  it("converts between RGB and HSV", () => {
    near(rgbToHsv([1, 0, 0]), [0, 1, 1]);
    near(rgbToHsv([0, 0.5, 0.5]), [180, 1, 0.5]);
    near(hsvToRgb(...rgbToHsv([0.2, 0.7, 0.4])), [0.2, 0.7, 0.4]);
    expect(rgbToHsv([0.3, 0.3, 0.3])[1]).toBe(0);
  });

  it("picks only colours inside the hue band, saturation and brightness ranges", () => {
    expect(selection(blue, SKY)).toBe(1);
    expect(selection(green, SKY)).toBe(0);
    expect(selection([0.5, 0.5, 0.5], SKY)).toBe(0); // grey is below the saturation floor
    expect(selection(blue, { ...SKY, lumaMax: 300 })).toBe(0);
    // Hue wraps around 360: red at 355° is 10° from a 5° centre.
    expect(selection(hsvToRgb(355, 0.8, 0.8), { ...DEFAULT_QUALIFIER, hue: 5, hueWidth: 15 })).toBe(1);
  });

  it("softens the edge of the band", () => {
    const soft = { ...SKY, soft: 300 };
    const edge = hsvToRgb(210 + 25 + 10, 0.6, 0.8);
    const w = selection(edge, soft);
    expect(w).toBeGreaterThan(0);
    expect(w).toBeLessThan(1);
    expect(selection(edge, SKY)).toBe(0);
  });

  it("corrects only what it picks", () => {
    const out = applyQualifier(blue, SKY);
    expect(rgbToHsv(out)[1]).toBeCloseTo(0.9, 3); // 0.6 × 1.5
    near(applyQualifier(green, SKY), green);
    const turned = applyQualifier(blue, { ...SKY, sat: 1000, hueShift: -90 });
    expect(rgbToHsv(turned)[0]).toBeCloseTo(120, 3);
  });

  it("shows the selection in colour and the rest grey", () => {
    near(applyQualifier(blue, SKY, true), applyQualifier(blue, SKY));
    const g = applyQualifier(green, SKY, true);
    expect(g[0]).toBeCloseTo(g[1]!, 6);
    expect(g[1]).toBeCloseTo(g[2]!, 6);
  });

  it("bakes into the look LUT after the curves", () => {
    const n = 9;
    const lut = bakeLook({ qualifier: { ...DEFAULT_QUALIFIER, hue: 0, hueWidth: 20, soft: 0, sat: 0 } }, n);
    const at = (r: number, g: number, b: number) => Array.from(lut.data.slice((r + n * g + n * n * b) * 3, (r + n * g + n * n * b) * 3 + 3)).map((v) => v / 65535);
    const red = at(8, 0, 0);
    expect(red[0]).toBeCloseTo(red[1]!, 3); // pure red fully desaturated
    near(at(0, 8, 0), [0, 1, 0]); // green untouched
    // Without a qualifier the look is the same as curves alone.
    const curves = { master: [[0, 0], [500, 600], [1000, 1000]] as [number, number][], red: [], green: [], blue: [] };
    expect(bakeLook({ curves }, n).data).toEqual(bakeCurves(curves, null, 0, n).data);
  });
});
