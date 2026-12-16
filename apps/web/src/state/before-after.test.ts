import { describe, expect, it } from "vitest";
import { NEUTRAL_GRADE, NO_EFFECTS } from "@framewright/engine-wasm";
import type { Layer } from "../player/compositor";
import { maskAt } from "../player/compositor";
import { beforeAfterLayers, hasLook, useBeforeAfter } from "./before-after";

const img = {} as HTMLCanvasElement;
const graded: Layer = { image: img, opacity: 1, blend: "normal", grade: { ...NEUTRAL_GRADE, saturation: 0 }, effects: { ...NO_EFFECTS, vignette: 500 }, lut: { id: "l", mix: 0.5 } };

describe("before / after", () => {
  it("lays the picture as shot over the graded one, left of the line", () => {
    const out = beforeAfterLayers([graded], 0.3);
    expect(out).toHaveLength(2);
    const before = out[1]!;
    expect(before.image).toBe(img);
    expect(before.grade).toBeUndefined();
    expect(before.effects).toBeUndefined();
    expect(before.lut).toBeUndefined();
    expect(maskAt([0.1, 0.5], before.mask!, 9 / 16)).toBe(1);
    expect(maskAt([0.29, 0.1], before.mask!, 9 / 16)).toBe(1);
    expect(maskAt([0.31, 0.5], before.mask!, 9 / 16)).toBe(0);
  });
  it("leaves plain, adjustment and masked layers alone", () => {
    const plain: Layer = { image: img, opacity: 1, blend: "normal" };
    expect(hasLook(plain)).toBe(false);
    expect(beforeAfterLayers([plain, { ...graded, adjust: true }, { ...graded, mask: { shape: "ellipse", x: 500, y: 500, width: 300, height: 300, feather: 0, invert: false } }], 0.5)).toHaveLength(3);
    expect(beforeAfterLayers([graded], 0)).toHaveLength(1);
  });
  it("keeps the line inside the picture", () => {
    useBeforeAfter.getState().set(1.4);
    expect(useBeforeAfter.getState().at).toBe(1);
    useBeforeAfter.getState().set(null);
    expect(useBeforeAfter.getState().at).toBeNull();
  });
});
