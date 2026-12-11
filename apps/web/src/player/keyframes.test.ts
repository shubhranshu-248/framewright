import { describe, expect, it } from "vitest";
import { IDENTITY_TRANSFORM, type TransformKey } from "@framewright/engine-wasm";
import { kenBurnsKeys, sourceAt, timelineAt, transformAt } from "./keyframes";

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

describe("keys on freeze frames and stills", () => {
  const S = 705_600_000;
  const still = { start: 10 * S, sourceIn: 0, freeze: true };

  it("run on the clip's own clock", () => {
    expect(sourceAt(still, 10)).toBe(0);
    expect(sourceAt(still, 13)).toBe(3 * S);
    expect(timelineAt(still, 3 * S)).toBe(13);
  });

  it("make a Ken Burns push-in that keeps rotation and crop", () => {
    const [from, to] = kenBurnsKeys({ ...IDENTITY_TRANSFORM, rotation: 50, cropLeft: 100 });
    expect(from.scale).toBe(1000);
    expect(to.scale).toBe(1150);
    expect([to.rotation, to.cropLeft]).toEqual([50, 100]);
    expect(to.x).not.toBe(from.x);
  });
});
