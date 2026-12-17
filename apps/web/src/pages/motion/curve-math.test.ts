import { groupProps } from "./Curves";
import { describe, expect, it } from "vitest";
import type { ClipView } from "@framewright/engine-wasm";
import { keysOf, rangeFor, snapToFrame, tOf, vOf, valueAt, xOf, yOf, OPACITY_PROP, type Frame } from "./curve-math";

const S = 705_600_000;
const clip = {
  id: "c",
  media: "m",
  start: 0,
  sourceIn: 0,
  duration: 4 * S,
  opacity: 1000,
  volumeMb: -300,
  opacityKeys: [
    { at: 0, value: 0 },
    { at: 2 * S, value: 1000 },
  ],
  transformKeys: [
    { at: S, transform: { x: 0, y: 0, scale: 500, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } },
    { at: 3 * S, transform: { x: 0, y: 0, scale: 1500, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } },
  ],
} as unknown as ClipView;

describe("curve editor maths", () => {
  it("reads keys and values per property", () => {
    expect(keysOf(clip, "scale").map((k) => k.value)).toEqual([500, 1500]);
    expect(valueAt(clip, "opacity", S)).toBe(500);
    expect(valueAt(clip, "scale", 2 * S)).toBe(1000);
    expect(valueAt(clip, "volume", S)).toBe(-300);
  });
  it("maps time and value to pixels and back", () => {
    const f: Frame = { width: 420, height: 220, pad: 10, t0: 0, t1: 4, min: 0, max: 1000 };
    expect(xOf(f, 2)).toBe(210);
    expect(tOf(f, 210)).toBe(2);
    expect(yOf(f, 1000)).toBe(10);
    expect(vOf(f, 110)).toBe(500);
  });
  it("widens the range to fit keys and snaps to frames", () => {
    expect(rangeFor(OPACITY_PROP, [{ at: 0, value: 500 }], 1000)).toEqual([0, 1000]);
    expect(rangeFor({ ...OPACITY_PROP, min: 100, max: 900 }, [{ at: 0, value: 50 }], 950)).toEqual([50, 950]);
    expect(snapToFrame(1.017, 30)).toBeCloseTo(1.0333, 3);
  });
});

describe("property groups", () => {
  it("sorts properties into level, transform, crop and effects in order", () => {
    const ids = ["opacity", "x", "scale", "cropLeft", "blur", "volume"].map((id) => ({ id }));
    expect(groupProps(ids).map(([g, l]) => [g, l.map((p) => p.id)])).toEqual([
      ["Level", ["opacity", "volume"]],
      ["Transform", ["x", "scale"]],
      ["Crop", ["cropLeft"]],
      ["Effects", ["blur"]],
    ]);
  });
});
