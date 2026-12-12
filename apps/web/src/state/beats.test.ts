import { describe, expect, it } from "vitest";
import { beatPeriod, detectBeats, onsetEnvelope, trackBeats } from "./beats";

/** Drum-like clicks every `period` seconds from `first`, over quiet noise. */
function clicks(secs: number, bpm: number, first: number, rate = 22050): Float32Array {
  const out = new Float32Array(Math.round(secs * rate));
  let seed = 1;
  for (let i = 0; i < out.length; i++) {
    seed = (seed * 16807) % 2147483647;
    out[i] = ((seed / 2147483647) * 2 - 1) * 0.01;
  }
  const period = 60 / bpm;
  for (let t = first; t < secs; t += period) {
    const s = Math.round(t * rate);
    for (let i = 0; i < 0.03 * rate && s + i < out.length; i++) out[s + i]! += Math.sin((2 * Math.PI * 180 * i) / rate) * Math.exp(-i / (0.008 * rate));
  }
  return out;
}

describe("beat detection", () => {
  it("finds the tempo and the beats of a click track", () => {
    const rate = 22050;
    const { times, bpm } = detectBeats(clicks(12, 120, 0.25, rate), rate);
    expect(bpm).toBeGreaterThan(115);
    expect(bpm).toBeLessThan(125);
    expect(times.length).toBeGreaterThanOrEqual(21);
    for (const t of times) {
      // Every beat within 40 ms of a click.
      const off = (((t - 0.25) % 0.5) + 0.5) % 0.5;
      expect(Math.min(off, 0.5 - off)).toBeLessThan(0.04);
    }
  });

  it("follows a faster song", () => {
    const rate = 22050;
    const { bpm } = detectBeats(clicks(12, 150, 0.1, rate), rate);
    expect(Math.abs(bpm - 150)).toBeLessThan(6);
  });

  it("finds nothing in silence", () => {
    const { env } = onsetEnvelope(new Float32Array(22050 * 2), 22050);
    expect(trackBeats(env, beatPeriod(env, 512 / 22050))).toEqual([]);
    expect(detectBeats(new Float32Array(100), 22050).times).toEqual([]);
  });
});
