import { describe, expect, it } from "vitest";
import { THUMB_SIZES, candidateTimes, coverRect, fitHeadline, frameScore } from "./thumbnail";

/** Every character 0.6 em wide. */
const mono = (line: string, size: number) => line.length * size * 0.6;

function image(w: number, h: number, px: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = px(x, y);
      d.set([r, g, b, 255], (y * w + x) * 4);
    }
  return d;
}

describe("thumbnail maker", () => {
  it("crops the middle of the frame to the thumbnail's shape", () => {
    expect(coverRect(1920, 1080, 1280, 720)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    const v = coverRect(1920, 1080, 1080, 1920);
    expect(v.h).toBeCloseTo(1080);
    expect(v.w).toBeCloseTo(607.5);
    expect(v.x).toBeCloseTo((1920 - 607.5) / 2);
    const sq = coverRect(1080, 1920, 1080, 1080);
    expect(sq).toEqual({ x: 0, y: 420, w: 1080, h: 1080 });
  });

  it("sets a short headline big on one line, in capitals", () => {
    const { lines, size } = fitHeadline("so good", mono, 1100, { maxSize: 144 });
    expect(lines).toEqual(["SO GOOD"]);
    expect(size).toBe(144);
  });

  it("wraps a longer headline and shrinks it to fit", () => {
    const { lines, size } = fitHeadline("I edited this whole video on a laptop", mono, 1100, { maxSize: 144, maxLines: 3 });
    expect(lines.length).toBeLessThanOrEqual(3);
    for (const l of lines) expect(mono(l, size)).toBeLessThanOrEqual(1100);
    expect(lines.join(" ")).toBe("I EDITED THIS WHOLE VIDEO ON A LAPTOP");
    expect(size).toBeLessThan(144);
  });

  it("never returns lines for an empty headline", () => {
    expect(fitHeadline("   ", mono, 500)).toEqual({ lines: [], size: 0 });
  });

  it("keeps at most the line limit when even the smallest size is too big", () => {
    const { lines, size } = fitHeadline("a ".repeat(200), mono, 100, { maxLines: 2, minSize: 20, maxSize: 40 });
    expect(lines.length).toBe(2);
    expect(size).toBe(20);
  });

  it("prefers a sharp, colourful, well-lit frame over a flat or dark one", () => {
    const w = 64;
    const h = 36;
    const flat = frameScore(image(w, h, () => [120, 120, 120]), w, h);
    const dark = frameScore(image(w, h, (x) => (x % 8 < 4 ? [10, 5, 5] : [0, 0, 0])), w, h);
    const busy = frameScore(image(w, h, (x, y) => ((x >> 2) + (y >> 2)) % 2 ? [240, 90, 40] : [40, 120, 220]), w, h);
    expect(busy).toBeGreaterThan(flat);
    expect(busy).toBeGreaterThan(dark);
    expect(frameScore(new Uint8ClampedArray(0), 0, 0)).toBe(0);
  });

  it("spreads candidate frames across the edit", () => {
    expect(candidateTimes(8, 4)).toEqual([1, 3, 5, 7]);
    expect(candidateTimes(0)).toEqual([]);
    expect(THUMB_SIZES.youtube).toMatchObject({ width: 1280, height: 720 });
  });
});
