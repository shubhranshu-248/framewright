import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND } from "@framewright/engine-wasm";
import { beatSpectra, fitPieces, fitPlan } from "./music-fit";

const beats = Array.from({ length: 120 }, (_, i) => i * 0.5);
/** Verse (A) / chorus (B) / verse: joins inside matching parts sound alike. */
const section = (i: number) => (i >= 40 && i < 80 ? 1 : 0);
const spectra = beats.map((_, i) => Float32Array.from({ length: 16 }, (_, b) => (b === section(i) ? 5 : 0) + (i % 4) * 0.1 * b));

describe("fitPlan", () => {
  it("cuts a stretch on the same count of the bar, between alike parts", () => {
    const p = fitPlan(beats, 60, 45, spectra)!;
    expect(p.resumeAt).toBeGreaterThan(p.cutAt);
    expect(((p.resumeAt - p.cutAt) / 0.5) % 4).toBe(0);
    expect(p.length).toBeGreaterThanOrEqual(45 - 0.25);
    expect(p.length).toBeLessThanOrEqual(49);
    expect(section(p.cutAt / 0.5)).toBe(section(p.resumeAt / 0.5));
  });

  it("repeats a stretch to make a song longer", () => {
    const p = fitPlan(beats, 60, 75, spectra)!;
    expect(p.resumeAt).toBeLessThan(p.cutAt);
    expect(p.length).toBeGreaterThanOrEqual(75 - 0.25);
  });

  it("keeps the opening and ending, and gives up when nothing fits", () => {
    const p = fitPlan(beats, 60, 45, spectra)!;
    expect(p.cutAt).toBeGreaterThanOrEqual(4);
    expect(p.resumeAt).toBeLessThanOrEqual(60 - 4);
    expect(fitPlan(beats, 60, 200, spectra)).toBeNull();
    expect(fitPlan(beats.slice(0, 10), 5, 3, spectra)).toBeNull();
  });
});

describe("fitPieces", () => {
  it("plays up to the cut, then from the resume point, trimmed to the target", () => {
    const f = (s: number) => Math.round(s * FLICKS_PER_SECOND);
    const pieces = fitPieces({ sourceIn: f(10) }, { cutAt: 20, resumeAt: 34, length: 46 }, 60, 45);
    expect(pieces).toEqual([
      [f(10), f(20)],
      [f(44), f(25)],
    ]);
  });
});

describe("beatSpectra", () => {
  it("puts a low and a high tone in different bands", () => {
    const rate = 16000;
    const tone = (hz: number) => Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));
    const [low] = beatSpectra(tone(100), rate, [0]);
    const [high] = beatSpectra(tone(4000), rate, [0]);
    const peak = (a: Float32Array) => a.indexOf(Math.max(...a));
    expect(peak(low!)).toBeLessThan(peak(high!));
  });
});
