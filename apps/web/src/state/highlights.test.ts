import { describe, expect, it } from "vitest";
import { findHighlights, secondFeatures } from "./highlights";

const PER_SEC = 50;

/** 20 ms levels in dB: quiet talk with a loud, busy stretch from `at` for `len` seconds. */
function levels(secs: number, busy: [number, number][]): Float32Array {
  const out = new Float32Array(secs * PER_SEC);
  let s = 3;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < out.length; i++) {
    const t = i / PER_SEC;
    const hot = busy.some(([a, l]) => t >= a && t < a + l);
    // Talk: -30 dB with gentle wobble. Busy: -12 dB with a sharp hit every 0.3 s.
    out[i] = hot ? (i % 15 === 0 ? -6 : -14 - rnd() * 4) : -30 - rnd() * 6;
  }
  return out;
}

describe("highlight finder", () => {
  it("scores loudness and sharp rises per second", () => {
    const f = secondFeatures(levels(10, [[4, 3]]));
    expect(f.loud.length).toBe(10);
    expect(f.loud[5]).toBeGreaterThan(f.loud[1]! + 10);
    expect(f.rises[5]).toBeGreaterThan(f.rises[1]!);
  });

  it("finds the lively stretches, best first, without overlap", () => {
    const found = findHighlights(levels(120, [[30, 8], [90, 12]]), { len: 8, count: 5 });
    expect(found.length).toBe(2);
    const starts = found.map((h) => h.start).sort((a, b) => a - b);
    expect(Math.abs(starts[0]! - 30)).toBeLessThanOrEqual(1);
    expect(starts[1]).toBeGreaterThanOrEqual(89);
    expect(starts[1]).toBeLessThanOrEqual(94);
    expect(found[0]!.score).toBeGreaterThanOrEqual(found[1]!.score);
  });

  it("finds nothing in an even clip", () => {
    expect(findHighlights(levels(60, []))).toEqual([]);
  });
});
