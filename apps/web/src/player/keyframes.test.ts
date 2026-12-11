import { describe, expect, it } from "vitest";
import { IDENTITY_TRANSFORM, type TransformKey } from "@framewright/engine-wasm";
import { sourceAt, timelineAt, transformAt } from "./keyframes";

const S = 705_600_000;
const keys: TransformKey[] = [
  { at: 10 * S, transform: { ...IDENTITY_TRANSFORM, scale: 1000 } },
  { at: 14 * S, transform: { ...IDENTITY_TRANSFORM, scale: 2000, x: 400 } },
];

describe("transform keyframes", () => {
  it("holds before the first key and after the last", () => {
    expect(transformAt(keys, 2)!.scale).toBe(1000);
    expect(transformAt(keys, 30)!.scale).toBe(2000);
    expect(transformAt([], 3)).toBeUndefined();
  });

  it("moves in a straight line between keys", () => {
    const mid = transformAt(keys, 12)!;
    expect(mid.scale).toBe(1500);
    expect(mid.x).toBe(200);
  });

  it("converts between timeline and media time at the clip's speed", () => {
    const clip = { start: 4 * S, sourceIn: 10 * S, speed: 2000 };
    expect(sourceAt(clip, 5)).toBe(12 * S);
    expect(timelineAt(clip, 14 * S)).toBeCloseTo(6);
  });
});
