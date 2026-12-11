import { describe, expect, it } from "vitest";
import { IDENTITY_TRANSFORM } from "@framewright/engine-wasm";
import { sourceUv, transformUniform } from "./compositor";

const size = [1920, 1080] as const;
const close = (a: [number, number] | null, b: [number, number]) => {
  expect(a).not.toBeNull();
  expect(a![0]).toBeCloseTo(b[0], 6);
  expect(a![1]).toBeCloseTo(b[1], 6);
};

describe("clip transform", () => {
  it("leaves the picture alone by default", () => {
    close(sourceUv([0.25, 0.75], IDENTITY_TRANSFORM, size), [0.25, 0.75]);
    expect(Array.from(transformUniform(undefined))).toEqual([0, 0, 1, 0, 0, 0, 0, 0]);
  });

  it("moves right and up", () => {
    const t = { ...IDENTITY_TRANSFORM, x: 250, y: 100 };
    // The picture centre now shows at 0.75 across, 0.4 down.
    close(sourceUv([0.75, 0.4], t, size), [0.5, 0.5]);
  });

  it("scales about the centre and leaves the rest empty", () => {
    const t = { ...IDENTITY_TRANSFORM, scale: 500 };
    close(sourceUv([0.5, 0.5], t, size), [0.5, 0.5]);
    close(sourceUv([0.75, 0.75], t, size), [1, 1]);
    expect(sourceUv([0.1, 0.1], t, size)).toBeNull();
  });

  it("rotates anticlockwise on screen, keeping pixels square", () => {
    const t = { ...IDENTITY_TRANSFORM, rotation: 900 };
    // A quarter turn anticlockwise: what was to the right of centre is now above it.
    const right = 0.5 + 100 / 1920;
    const up = 0.5 - 100 / 1080;
    close(sourceUv([0.5, up], t, size), [right, 0.5]);
  });

  it("crops each side", () => {
    const t = { ...IDENTITY_TRANSFORM, cropLeft: 200, cropBottom: 100 };
    expect(sourceUv([0.1, 0.5], t, size)).toBeNull();
    expect(sourceUv([0.5, 0.95], t, size)).toBeNull();
    close(sourceUv([0.5, 0.5], t, size), [0.5, 0.5]);
  });
});
