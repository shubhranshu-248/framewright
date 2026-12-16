import { describe, expect, it } from "vitest";
import { exposureMap, exposureSummary, onStripe, paintExposure } from "./exposure";

function frame(pixels: [number, number, number][]): Uint8ClampedArray {
  return new Uint8ClampedArray(pixels.flatMap(([r, g, b]) => [r, g, b, 255]));
}

describe("exposure warnings", () => {
  it("marks blown-out channels and crushed blacks", () => {
    const m = exposureMap(frame([[255, 255, 255], [255, 120, 90], [128, 128, 128], [3, 3, 3], [0, 0, 40]]), 5, 1);
    expect([...m.mask]).toEqual([1, 1, 0, 2, 2]);
    expect(m.over).toBeCloseTo(0.4);
    expect(m.under).toBeCloseTo(0.4);
    // Deep blue alone is dark but not crushed past what a grade can lift.
    expect(exposureMap(frame([[0, 0, 200]]), 1, 1).mask[0]).toBe(0);
  });

  it("paints stripes only on marked pixels, red for blown out and blue for crushed", () => {
    const w = 6;
    const m = { mask: new Uint8Array([1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0]), over: 1 / 3, under: 1 / 3 };
    const px = paintExposure(m, w, 3);
    const at = (x: number, y: number) => [...px.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];
    const striped = [0, 1, 2, 3, 4, 5].filter((x) => at(x, 0)[3]! > 0);
    expect(striped).toEqual([0, 1, 2]);
    expect(at(0, 0)[0]).toBe(255);
    // Row 1 is crushed: blue stripes, shifted one pixel along the diagonal.
    expect(at(0, 1)).toEqual([40, 120, 255, 200]);
    expect(at(2, 1)[3]).toBe(0);
    expect([0, 1, 2, 3, 4, 5].every((x) => at(x, 2)[3] === 0)).toBe(true);
    expect(onStripe(0, 0, 3)).toBe(false);
  });

  it("sums it up in words", () => {
    expect(exposureSummary({ over: 0.023, under: 0 })).toBe("2% blown out · 0% crushed");
    expect(exposureSummary({ over: 0.004, under: 0.5 })).toBe("under 1% blown out · 50% crushed");
  });
});
