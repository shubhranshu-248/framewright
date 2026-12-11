import { describe, expect, it } from "vitest";
import type { ClipView } from "@framewright/engine-wasm";
import { levelAt } from "./keyframes";
import { automateClipGain, gainOfKeys } from "./audio";
import { opacityAt } from "./resolve";

const S = 705_600_000;

describe("opacity and volume keyframes", () => {
  it("holds before the first key, blends between and holds after the last", () => {
    const keys = [
      { at: 2 * S, value: 0 },
      { at: 4 * S, value: 1000 },
    ];
    expect(levelAt(keys, 1)).toBe(0);
    expect(levelAt(keys, 3)).toBe(500);
    expect(levelAt(keys, 9)).toBe(1000);
    expect(levelAt([], 1)).toBeUndefined();
  });

  it("reads a clip's opacity at timeline time through its media time", () => {
    // Clip at timeline 10 s shows media from 2 s; keys at media 2 s and 4 s.
    const clip = {
      id: "c",
      media: "m",
      start: 10 * S,
      sourceIn: 2 * S,
      duration: 5 * S,
      opacity: 1000,
      opacityKeys: [
        { at: 2 * S, value: 0 },
        { at: 4 * S, value: 1000 },
      ],
    } as unknown as ClipView;
    expect(opacityAt(clip, 10)).toBe(0);
    expect(opacityAt(clip, 11)).toBeCloseTo(0.5);
    expect(opacityAt({ ...clip, opacityKeys: [] }, 11)).toBe(1);
  });

  it("moves volume in decibels and writes the curve onto the gain", () => {
    const keys = [
      { t: 10, mb: 0 },
      { t: 11, mb: -2000 },
    ];
    expect(gainOfKeys(keys, 9)).toBe(1);
    expect(gainOfKeys(keys, 10.5)).toBeCloseTo(10 ** (-10 / 20), 5);
    expect(gainOfKeys(keys, 12)).toBeCloseTo(0.1, 5);
    const calls: [string, number, number][] = [];
    const param = {
      setValueAtTime: (v: number, t: number) => calls.push(["set", v, t]),
      linearRampToValueAtTime: (v: number, t: number) =>
        calls.push(["ramp", v, t]),
    } as unknown as AudioParam;
    const clip = {
      mediaId: "m",
      startSecs: 10,
      sourceInSecs: 0,
      durationSecs: 3,
      gain: 1,
      fadeInSecs: 0,
      fadeOutSecs: 0,
      trackId: "t",
      trackGain: 1,
      speed: 1,
      volumeKeys: keys,
    };
    automateClipGain(param, clip, (t) => t, 0);
    expect(calls[0]).toEqual(["set", 1, 10]);
    expect(calls.at(-1)![1]).toBeCloseTo(0.1, 5);
    expect(calls.at(-1)![2]).toBe(13);
    // Halfway between the keys the curve sits at -10 dB, not halfway in gain.
    const mid = calls.find((c) => Math.abs(c[2] - 10.5) < 0.011)!;
    expect(mid[1]).toBeCloseTo(10 ** (-10 / 20), 2);
  });
});
