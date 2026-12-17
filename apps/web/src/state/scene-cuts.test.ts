import { describe, expect, it } from "vitest";
import { secondsToFlicks } from "@framewright/engine-wasm";
import { cutsOnTimeline, difference, findCuts, histogram, shotNames } from "./scene-cuts";

function solid(r: number, g: number, b: number, n = 16): Uint8ClampedArray {
  const a = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) a.set([r, g, b, 255], i * 4);
  return a;
}

describe("scene cuts", () => {
  it("histograms sum to one per channel and compare 0..1", () => {
    const red = histogram(solid(255, 0, 0));
    const blue = histogram(solid(0, 0, 255));
    expect(red.reduce((a, b) => a + b, 0)).toBeCloseTo(3, 5);
    expect(difference(red, red)).toBe(0);
    expect(difference(red, blue)).toBeCloseTo(2 / 3, 5);
    expect(difference(histogram(solid(0, 0, 0)), histogram(solid(255, 255, 255)))).toBeCloseTo(1, 5);
  });

  it("finds hard cuts and ignores busy shots and flicker", () => {
    const frames: { t: number; diff: number }[] = [];
    for (let i = 0; i < 150; i++) {
      const t = i / 30;
      let diff = 0.02;
      if (i === 45) diff = 0.8; // a cut at 1.5 s
      if (i >= 75 && i < 100) diff = 0.35 + (i % 2) * 0.1; // a fast pan: big but steady change
      if (i === 135) diff = 0.7; // a cut at 4.5 s
      if (i === 140) diff = 0.5; // a flash: two frames that jump and come back
      if (i === 141) diff = 0.5;
      frames.push({ t, diff });
    }
    const cuts = findCuts(frames);
    expect(cuts.map((c) => +c.toFixed(2))).toEqual([1.5, 4.5]);
  });

  it("maps media times to the clip on the timeline", () => {
    const c = { start: secondsToFlicks(10), sourceIn: secondsToFlicks(5), duration: secondsToFlicks(4), speed: 2000 };
    // At 2x, media 9 s is 2 s into the clip; media 20 s is past its end.
    expect(cutsOnTimeline(c, [5, 9, 12.8, 20])).toEqual([secondsToFlicks(12), secondsToFlicks(13.9)]);
  });
});

describe("marking scene cuts", () => {
  it("names the shots after the first", () => {
    expect(shotNames(3)).toEqual(["Shot 2", "Shot 3", "Shot 4"]);
    expect(shotNames(0)).toEqual([]);
  });
});
