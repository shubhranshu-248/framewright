import { describe, expect, it } from "vitest";
import { applyHueCurves } from "./curves";
import { colourPopLook, hueOfHex } from "./film-looks";
import { rgbToHsv } from "./qualifier";

const sat = (rgb: [number, number, number], hue: number) => rgbToHsv(applyHueCurves(rgb, colourPopLook(hue).curves))[1];

describe("colour pop", () => {
  it("reads the hue of a picked colour, and none for greys", () => {
    expect(hueOfHex("#ff0000")).toBeCloseTo(0);
    expect(hueOfHex("#00ff00")).toBeCloseTo(120);
    expect(hueOfHex("#0000ff")).toBeCloseTo(240);
    expect(hueOfHex("#808080")).toBeNull();
  });
  it("keeps the picked colour and drains the rest", () => {
    expect(sat([0.85, 0.15, 0.17], 358)).toBeGreaterThan(0.8);
    expect(sat([0.15, 0.3, 0.85], 358)).toBeLessThan(0.02);
    expect(sat([0.2, 0.8, 0.2], 358)).toBeLessThan(0.02);
    expect(sat([0.2, 0.8, 0.2], 120)).toBeGreaterThan(0.7);
    expect(sat([0.85, 0.15, 0.17], 120)).toBeLessThan(0.02);
  });
  it("fades at the edge of the band instead of cutting", () => {
    const mid = sat([0.85, 0.45, 0.1], 0); // orange, about 28 degrees from red
    expect(mid).toBeGreaterThan(0.05);
    expect(mid).toBeLessThan(0.8);
  });
});
