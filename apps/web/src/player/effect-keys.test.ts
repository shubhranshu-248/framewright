import { describe, expect, it } from "vitest";
import type { ClipView } from "@framewright/engine-wasm";
import { effectsAt } from "./resolve";
import { fixedLevel, levelKeysOf } from "./keyframes";
import { isTransformProp, keysOf, valueAt } from "../pages/motion/curve-math";

const S = 705_600_000;
const clip = (extra: Partial<ClipView>) =>
  ({ id: "c", media: "m", start: 0, sourceIn: 0, duration: 4 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, ...extra }) as ClipView;

describe("keyframed effects", () => {
  it("animate between keys and leave the rest fixed", () => {
    const c = clip({
      effects: { blur: 0, sharpen: 0, vignette: 300, glow: 0, grain: 0 },
      effectKeys: { blur: [{ at: 0, value: 1000 }, { at: 2 * S, value: 0 }] },
    });
    expect(effectsAt(c, 0)).toMatchObject({ blur: 1000, vignette: 300 });
    expect(effectsAt(c, 1)).toMatchObject({ blur: 500, vignette: 300 });
    expect(effectsAt(c, 3)).toMatchObject({ blur: 0, vignette: 300 });
  });
  it("are off when every amount is zero", () => {
    expect(effectsAt(clip({}), 1)).toBeUndefined();
    expect(effectsAt(clip({ effectKeys: { glow: [{ at: 0, value: 0 }] } }), 1)).toBeUndefined();
    expect(effectsAt(clip({ effectKeys: { glow: [{ at: 0, value: 0 }, { at: 2 * S, value: 800 }] } }), 1)).toMatchObject({ glow: 400 });
  });
  it("reads keys and fixed amounts by level", () => {
    const c = clip({ effects: { blur: 0, sharpen: 0, vignette: 0, glow: 250, grain: 0 }, effectKeys: { grain: [{ at: S, value: 100 }] } });
    expect(levelKeysOf(c, "grain")).toHaveLength(1);
    expect(levelKeysOf(c, "blur")).toEqual([]);
    expect(fixedLevel(c, "glow")).toBe(250);
    expect(fixedLevel(clip({}), "glow")).toBe(0);
    expect(fixedLevel(c, "opacity")).toBe(1000);
  });
  it("show up in the curve editor as levels, not transform fields", () => {
    const c = clip({ effectKeys: { vignette: [{ at: 0, value: 0, ease: "in" }, { at: 2 * S, value: 1000 }] } });
    expect(isTransformProp("vignette")).toBe(false);
    expect(isTransformProp("scale")).toBe(true);
    expect(keysOf(c, "vignette").map((k) => k.ease)).toEqual(["in", "linear"]);
    expect(valueAt(c, "vignette", S)).toBeCloseTo(125, 6);
  });
});
