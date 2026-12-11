import { describe, expect, it } from "vitest";
import { GREEN_KEY } from "@framewright/engine-wasm";
import { keyPixel, keyUniform } from "./compositor";

describe("chroma keyer", () => {
  it("is off without a key", () => {
    expect(keyUniform(undefined)[3]).toBe(0);
    expect(keyUniform(GREEN_KEY)[3]).toBe(1);
  });

  it("keys out the screen and its shades, keeps skin, grey and white", () => {
    const screen = [0x00 / 255, 0xb1 / 255, 0x40 / 255] as const;
    expect(keyPixel(screen, GREEN_KEY).alpha).toBe(0);
    expect(keyPixel([0.1, 0.6, 0.25], GREEN_KEY).alpha).toBe(0);
    for (const keep of [
      [0.9, 0.7, 0.6],
      [0.5, 0.5, 0.5],
      [1, 1, 1],
      [0.8, 0.1, 0.1],
    ] as const)
      expect(keyPixel(keep, GREEN_KEY).alpha).toBe(1);
  });

  it("gives a soft edge between tolerance and softness", () => {
    const a = keyPixel([0.2, 0.6, 0.3], GREEN_KEY).alpha;
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
    expect(keyPixel([0.2, 0.6, 0.3], { ...GREEN_KEY, softness: 0 }).alpha).toBe(1);
  });

  it("takes green spill out of edges without touching neutral colours", () => {
    const spilled = keyPixel([0.6, 0.75, 0.55], GREEN_KEY).rgb;
    expect(spilled[1]).toBeLessThan(0.75);
    const grey = keyPixel([0.5, 0.5, 0.5], GREEN_KEY).rgb;
    grey.forEach((v) => expect(v).toBeCloseTo(0.5, 5));
    const none = keyPixel([0.6, 0.75, 0.55], { ...GREEN_KEY, spill: 0 }).rgb;
    expect(none[1]).toBeCloseTo(0.75, 5);
  });
});
