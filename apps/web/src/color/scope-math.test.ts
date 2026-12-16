import { describe, expect, it } from "vitest";
import { VECTOR_SIZE, WAVE_ROWS, cellLevel, histogram, histogramPeak, luma709, parade, vectorPoint, vectorscope, waveform } from "./scope-math";

/** A w×h frame filled with one colour. */
function flat(w: number, h: number, rgb: [number, number, number]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < px.length; i += 4) px.set([...rgb, 255], i);
  return px;
}

describe("scopes", () => {
  it("puts white at the top of the waveform and black at the bottom", () => {
    const w = 4;
    const white = waveform(flat(w, 2, [255, 255, 255]), w, 2);
    expect(white.counts[0 * w + 1]).toBe(2);
    const black = waveform(flat(w, 2, [0, 0, 0]), w, 2);
    expect(black.counts[(WAVE_ROWS - 1) * w + 3]).toBe(2);
    expect(luma709(255, 0, 0)).toBeCloseTo(54.2, 1);
  });

  it("splits the parade into red, green and blue thirds", () => {
    const w = 2;
    const c = parade(flat(w, 1, [255, 0, 0]), w, 1);
    // Red column 0 at the top; green and blue columns at the bottom.
    expect(c.counts[0]).toBe(1);
    expect(c.counts[(WAVE_ROWS - 1) * c.cols + w]).toBe(1);
    expect(c.counts[(WAVE_ROWS - 1) * c.cols + 2 * w]).toBe(1);
  });

  it("keeps greys at the vectorscope centre and moves colours out by hue", () => {
    const mid = VECTOR_SIZE / 2;
    expect(vectorPoint(128, 128, 128)).toEqual([mid, mid]);
    const [rx, ry] = vectorPoint(255, 0, 0);
    expect(ry).toBeLessThan(mid); // red: Cr up
    expect(rx).toBeLessThan(mid); // and a little toward -Cb
    const [bx] = vectorPoint(0, 0, 255);
    expect(bx).toBeGreaterThan(mid + 40); // blue: far +Cb
    const v = vectorscope(flat(3, 3, [0, 0, 255]), 3, 3);
    expect(v.counts.reduce((a, b) => a + b, 0)).toBe(9);
  });

  it("shows empty cells as nothing and busy cells at full brightness", () => {
    const c = waveform(flat(8, 8, [100, 100, 100]), 8, 8);
    expect(cellLevel(0, c)).toBe(0);
    expect(cellLevel(8, c)).toBe(1);
  });
});

describe("histogram", () => {
  const px = (pixels: [number, number, number][]) => new Uint8ClampedArray(pixels.flatMap(([r, g, b]) => [r, g, b, 255]));

  it("counts each channel and luma by level", () => {
    const h = histogram(px([[255, 0, 0], [10, 20, 30], [10, 20, 30], [128, 128, 128]]), 4, 1);
    expect(h.samples).toBe(4);
    expect([h.r[255], h.r[10], h.r[128]]).toEqual([1, 2, 1]);
    expect([h.g[0], h.g[20], h.b[30]]).toEqual([1, 2, 2]);
    expect(h.luma[128]).toBe(1);
    expect(h.luma[Math.round(luma709(255, 0, 0))]).toBe(1);
  });

  it("scales to the tallest bar that is not pure black or white", () => {
    const h = histogram(px([[0, 0, 0], [0, 0, 0], [0, 0, 0], [100, 100, 100]]), 4, 1);
    expect(histogramPeak(h)).toBe(1);
    const black = histogram(px([[0, 0, 0], [0, 0, 0]]), 2, 1);
    expect(histogramPeak(black)).toBe(2);
  });
});
