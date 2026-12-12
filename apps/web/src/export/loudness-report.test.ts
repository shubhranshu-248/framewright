import { describe, expect, it } from "vitest";
import { integratedLoudness } from "./loudness";
import { PLATFORM_TARGETS, loudnessReport, truePeak, versusTarget } from "./loudness-report";

const RATE = 48000;
const tone = (hz: number, secs: number, amp: number) => Float32Array.from({ length: Math.round(RATE * secs) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE));

describe("loudness report", () => {
  it("reads a full-scale 1 kHz sine in one channel as -3.01 LUFS, the BS.1770 reference", () => {
    const s = tone(1000, 10, 1);
    const one = loudnessReport([s, new Float32Array(s.length)], RATE);
    expect(one.integrated).toBeCloseTo(-3.01, 1);
    expect(one.integrated).toBeCloseTo(integratedLoudness([s, new Float32Array(s.length)], RATE), 1);
    expect(one.momentaryMax).toBeCloseTo(one.integrated, 1);
    expect(one.shortTermMax).toBeCloseTo(one.integrated, 1);
    expect(one.range).toBeCloseTo(0, 1);
  });

  it("measures the range of a mix that gets louder", () => {
    const quiet = tone(1000, 10, 0.05);
    const loud = tone(1000, 10, 0.5);
    const mix = new Float32Array(quiet.length + loud.length);
    mix.set(quiet, 0);
    mix.set(loud, quiet.length);
    const r = loudnessReport([mix, mix], RATE);
    expect(r.range).toBeGreaterThan(15);
    expect(r.range).toBeLessThan(21);
  });

  it("finds peaks between samples", () => {
    // A quarter-rate sine sampled at 45° phase never hits its crest on a sample.
    const n = 4800;
    const s = Float32Array.from({ length: n }, (_, i) => Math.sin((Math.PI / 2) * i + Math.PI / 4));
    const sample = Math.max(...s.map(Math.abs));
    expect(sample).toBeCloseTo(Math.SQRT1_2, 3);
    expect(truePeak([s])).toBeGreaterThan(0.95);
    expect(truePeak([new Float32Array(10)])).toBe(0);
  });

  it("says how far each platform target is", () => {
    const r = loudnessReport([tone(1000, 5, 0.1), tone(1000, 5, 0.1)], RATE);
    const yt = versusTarget(r, PLATFORM_TARGETS.find((t) => t.id === "youtube")!);
    expect(yt.change).toBeCloseTo(-14 - r.integrated, 6);
    expect(yt.ok).toBe(Math.abs(yt.change) <= 1);
    const silent = loudnessReport([new Float32Array(48000)], RATE);
    expect(silent.integrated).toBe(Number.NEGATIVE_INFINITY);
    expect(versusTarget(silent, PLATFORM_TARGETS[0]!).change).toBe(0);
  });
});
