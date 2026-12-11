import { describe, expect, it } from "vitest";
import { integratedLoudness, planLoudness } from "./loudness";

function sine(freq: number, amp: number, secs: number, rate: number): Float32Array {
  const x = new Float32Array(Math.round(secs * rate));
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate);
  return x;
}

describe("loudness (BS.1770)", () => {
  it("reads a full-scale 997 Hz tone in one channel as about -3 LUFS", () => {
    const rate = 48000;
    const tone = sine(997, 1, 5, rate);
    const l = integratedLoudness([tone, new Float32Array(tone.length)], rate);
    expect(l).toBeGreaterThan(-3.3);
    expect(l).toBeLessThan(-2.7);
  });

  it("works at 44.1 kHz too and drops 20 dB for a tenth of the level", () => {
    const rate = 44100;
    const a = integratedLoudness([sine(997, 0.5, 4, rate), sine(997, 0.5, 4, rate)], rate);
    const b = integratedLoudness([sine(997, 0.05, 4, rate), sine(997, 0.05, 4, rate)], rate);
    expect(a - b).toBeCloseTo(20, 1);
  });

  it("treats silence as no loudness", () => {
    expect(integratedLoudness([new Float32Array(48000), new Float32Array(48000)], 48000)).toBe(Number.NEGATIVE_INFINITY);
  });

  it("raises a quiet mix to the target, held back by the peak ceiling", () => {
    const rate = 48000;
    const quiet = [sine(997, 0.05, 3, rate), sine(997, 0.05, 3, rate)];
    const plan = planLoudness(quiet, rate, -14);
    expect(plan.result).toBeCloseTo(-14, 1);
    expect(plan.limitedByPeak).toBe(false);
    const loudTarget = planLoudness(quiet, rate, 0);
    expect(loudTarget.limitedByPeak).toBe(true);
    expect(0.05 * loudTarget.gain).toBeCloseTo(10 ** (-1 / 20), 3);
  });
});
