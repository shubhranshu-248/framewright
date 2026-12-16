import { describe, expect, it } from "vitest";
import { MUSIC_STYLES, renderMusic } from "./music";

const RATE = 8000;
const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (a: Float32Array, from: number, to: number) => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i]! * a[i]!;
  return Math.sqrt(s / Math.max(1, to - from));
};

describe("library music", () => {
  it("has four styles with their own names", () => {
    expect(MUSIC_STYLES.map((s) => s.id)).toEqual(["lofi", "upbeat", "ambient", "cinematic"]);
  });

  for (const style of MUSIC_STYLES) {
    it(`makes ${style.name} at exactly the asked length, with headroom, ending in silence`, () => {
      const [l, r] = renderMusic(style, 12, RATE);
      expect(l.length).toBe(12 * RATE);
      expect(r.length).toBe(12 * RATE);
      expect(20 * Math.log10(Math.max(peak(l), peak(r)))).toBeCloseTo(-6, 1);
      expect(rms(l, RATE, 9 * RATE)).toBeGreaterThan(0.02);
      expect(Math.abs(l[l.length - 1]!)).toBeLessThan(1e-3);
      expect(l.every((v) => Number.isFinite(v))).toBe(true);
    });
  }

  it("is the same every time, and another take differs", () => {
    const style = MUSIC_STYLES[1]!;
    const a = renderMusic(style, 6, RATE)[0];
    const b = renderMusic(style, 6, RATE)[0];
    const c = renderMusic(style, 6, RATE, 1)[0];
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("handles very short lengths", () => {
    const [l] = renderMusic(MUSIC_STYLES[0]!, 4, RATE);
    expect(l.length).toBe(4 * RATE);
    expect(peak(l)).toBeGreaterThan(0);
  });
});
