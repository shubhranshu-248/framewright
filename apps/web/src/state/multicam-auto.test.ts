import { describe, expect, it } from "vitest";
import { FOLLOW_WIN, followLevels, speakerCuts } from "./multicam-auto";

/** Levels from a script of [seconds, dB per angle] stretches. */
function script(parts: [number, number[]][]): Float32Array[] {
  const n = parts[0]![1].length;
  const out: number[][] = Array.from({ length: n }, () => []);
  for (const [secs, db] of parts) for (let w = 0; w < Math.round(secs / FOLLOW_WIN); w++) db.forEach((v, a) => out[a]!.push(v));
  return out.map((a) => Float32Array.from(a));
}

describe("speakerCuts", () => {
  it("cuts to whoever talks, where they began", () => {
    const lv = script([[4, [-20, -50]], [4, [-50, -20]], [4, [-20, -50]]]);
    const cuts = speakerCuts(lv, 10);
    expect(cuts.map((c) => c.angle)).toEqual([0, 1, 0]);
    expect(cuts[1]!.at).toBeCloseTo(14);
    expect(cuts[2]!.at).toBeCloseTo(18);
  });

  it("ignores a quick interjection and keeps shots long enough", () => {
    const lv = script([[3, [-20, -50]], [0.3, [-50, -20]], [3, [-20, -50]]]);
    expect(speakerCuts(lv, 0).map((c) => c.angle)).toEqual([0]);
    const quick = script([[0.5, [-20, -50]], [3, [-50, -20]]]);
    const cuts = speakerCuts(quick, 0, { minShot: 2 });
    expect(cuts[1]!.at).toBeCloseTo(2);
  });

  it("goes wide when both talk, and opens on the first speaker", () => {
    const lv = script([[1, [-60, -60, -60]], [3, [-50, -20, -50]], [3, [-22, -21, -50]]]);
    const cuts = speakerCuts(lv, 0, { wide: 2 });
    expect(cuts.map((c) => c.angle)).toEqual([1, 2]);
  });
});

describe("followLevels", () => {
  it("measures loudness per window", () => {
    const rate = 1000;
    const tone = Float32Array.from({ length: rate }, (_, i) => 0.5 * Math.sin(i));
    const lv = followLevels(tone, rate);
    expect(lv.length).toBe(10);
    expect(lv[5]!).toBeCloseTo(10 * Math.log10(0.125), 0);
  });
});
