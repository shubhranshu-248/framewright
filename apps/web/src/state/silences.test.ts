import { describe, expect, it } from "vitest";
import { findPauses, quietLevel, windowLevels } from "./silences";

const RATE = 8000;

/** Tone ("speech") and near-silence in turns: [seconds, loud?] pairs. */
function speech(parts: [number, boolean][]): Float32Array {
  const total = parts.reduce((n, [s]) => n + s, 0);
  const out = new Float32Array(Math.round(total * RATE));
  let at = 0;
  let seed = 7;
  for (const [secs, loud] of parts) {
    const n = Math.round(secs * RATE);
    for (let i = 0; i < n; i++) {
      seed = (seed * 16807) % 2147483647;
      const hiss = ((seed / 2147483647) * 2 - 1) * 0.003;
      out[at + i] = hiss + (loud ? 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE) : 0);
    }
    at += n;
  }
  return out;
}

describe("pause removal", () => {
  it("measures window loudness in dBFS", () => {
    const l = windowLevels(new Float32Array(RATE).fill(0.5), RATE);
    expect(l.length).toBe(50);
    expect(l[0]).toBeCloseTo(-6.02, 1);
  });

  it("judges the quiet level from the clip, within limits", () => {
    expect(quietLevel(new Float32Array([-90, -90, -90, -10]))).toBe(-60);
    expect(quietLevel(new Float32Array([-20, -20, -20]))).toBe(-30);
    expect(quietLevel(new Float32Array([-50, -50, -10]))).toBeCloseTo(-44, 5);
  });

  it("finds long pauses with margins and leaves breaths", () => {
    const levels = windowLevels(speech([[1, true], [1, false], [1, true], [0.3, false], [1, true], [0.8, false]]), RATE);
    const p = findPauses(levels);
    expect(p).toHaveLength(2);
    expect(p[0]![0]).toBeCloseTo(1.15, 2);
    expect(p[0]![1]).toBeCloseTo(1.85, 2);
    // The trailing pause runs to the end (no margin there).
    expect(p[1]![0]).toBeCloseTo(4.45, 2);
    expect(p[1]![1]).toBeCloseTo(5.1, 2);
  });

  it("removes a pause at the very start up to the first word", () => {
    const p = findPauses(windowLevels(speech([[0.8, false], [1, true]]), RATE));
    expect(p).toHaveLength(1);
    expect(p[0]![0]).toBe(0);
    expect(p[0]![1]).toBeCloseTo(0.65, 2);
  });
});
