import { NO_EFFECTS } from "@framewright/engine-wasm";
import { describe, expect, it } from "vitest";
import { kaleidoAt, kaleidoWedges, layerUniform } from "./compositor";

describe("kaleidoscope", () => {
  it("maps the amount to an even wedge count", () => {
    expect(kaleidoWedges(0)).toBe(0);
    expect(kaleidoWedges(1)).toBe(4);
    expect(kaleidoWedges(500)).toBe(8);
    expect(kaleidoWedges(1000)).toBe(12);
  });
  it("goes in fx3.w", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", effects: { ...NO_EFFECTS, kaleidoscope: 1000 } }, 0, 0));
    expect(f[348 / 4]).toBe(12);
  });
  it("leaves the wedge pointing up as it is", () => {
    const [x, y] = kaleidoAt(0.5, 0.2, 6, 16 / 9);
    expect(x).toBeCloseTo(0.5);
    expect(y).toBeCloseTo(0.2);
  });
  it("repeats it round the centre", () => {
    const up = kaleidoAt(0.5, 0.2, 4, 1);
    const down = kaleidoAt(0.5, 0.8, 4, 1);
    const right = kaleidoAt(0.8, 0.5, 4, 1);
    expect(down[0]).toBeCloseTo(up[0]);
    expect(down[1]).toBeCloseTo(up[1]);
    expect(right[1]).toBeCloseTo(up[1]);
  });
  it("mirrors neighbouring points the same way", () => {
    const a = kaleidoAt(0.45, 0.2, 6, 1);
    const b = kaleidoAt(0.55, 0.2, 6, 1);
    expect(a[0]).toBeCloseTo(b[0]);
    expect(a[1]).toBeCloseTo(b[1]);
  });
});
