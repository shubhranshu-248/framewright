import { describe, expect, it } from "vitest";
import { ENV_RATE, bestLag, onsetCurve, trusted } from "./sync";

const RATE = 16000;

/** Seeded noise bursts of varied loudness and spacing, like speech or claps. */
function scene(secs: number, seed: number): Float32Array {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const out = new Float32Array(secs * RATE);
  let t = 0;
  while (t < out.length) {
    const len = Math.floor((0.05 + rnd() * 0.3) * RATE);
    const amp = 0.05 + rnd() * 0.6;
    for (let i = 0; i < len && t + i < out.length; i++) out[t + i] = (rnd() * 2 - 1) * amp;
    t += len + Math.floor((0.05 + rnd() * 0.5) * RATE);
  }
  return out;
}

describe("sync by sound", () => {
  it("finds where a later recording starts inside an earlier one", () => {
    const room = scene(30, 7);
    // The camera started 4.321 s in, and its microphone is quieter and noisier.
    const offset = Math.round(4.321 * RATE);
    let s = 99;
    const cam = room.slice(offset, offset + 20 * RATE).map((v) => v * 0.3 + ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32 - 0.5) * 0.01);
    const m = bestLag(onsetCurve(room, RATE), onsetCurve(cam, RATE));
    expect(Math.abs(m.lag / ENV_RATE - 4.321)).toBeLessThan(0.003);
    expect(trusted(m)).toBe(true);
  });

  it("finds a negative offset when the second clip started first", () => {
    const room = scene(25, 3);
    const offset = Math.round(2.5 * RATE);
    const m = bestLag(onsetCurve(room.slice(offset), RATE), onsetCurve(room, RATE));
    expect(m.lag / ENV_RATE).toBeCloseTo(-2.5, 2);
  });

  it("does not trust unrelated sound", () => {
    const m = bestLag(onsetCurve(scene(20, 1), RATE), onsetCurve(scene(20, 2), RATE));
    expect(trusted(m)).toBe(false);
  });
});
