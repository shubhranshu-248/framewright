import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { bulgeAt, layerUniform } from "./compositor";

describe("lens bulge", () => {
  it("goes in fx4.y as 0..1", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", effects: { ...NO_EFFECTS, bulge: 600 } }, 0, 0));
    expect(f[356 / 4]).toBeCloseTo(0.6);
  });
  it("keeps the centre and the corners in place", () => {
    expect(bulgeAt(0.5, 0.5, 1000, 16 / 9)).toEqual([0.5, 0.5]);
    const [x, y] = bulgeAt(1, 1, 1000, 16 / 9);
    expect(x).toBeCloseTo(1);
    expect(y).toBeCloseTo(1);
  });
  it("magnifies the middle", () => {
    const [x] = bulgeAt(0.6, 0.5, 1000, 1);
    expect(x).toBeGreaterThan(0.5);
    expect(x).toBeLessThan(0.6);
  });
  it("does nothing at 0", () => {
    expect(bulgeAt(0.3, 0.7, 0, 1)[0]).toBeCloseTo(0.3);
    expect(bulgeAt(0.3, 0.7, 0, 1)[1]).toBeCloseTo(0.7);
  });
});
