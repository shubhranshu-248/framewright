import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { arrowPoints, barHeight, barsFor, shapeBox, shapePreset } from "./shapes";
import { cleanLook, lookOf } from "../state/brand-kit";

const style = (over: Partial<TitleStyle>): TitleStyle => ({ text: "", size: 108, color: "#ffffff", x: 500, y: 500, backdrop: false, ...over });

describe("shapes behind titles", () => {
  it("sizes the shape from the frame and lines it up with the text", () => {
    expect(shapeBox(style({ shapeW: 400, shapeH: 200 }), 1920, 1080)).toEqual({ left: 576, top: 432, w: 768, h: 216 });
    // Left-aligned: the box starts just left of where the text starts (pad = 0.45 of the text size).
    const left = shapeBox(style({ align: "left", x: 100, shapeW: 400, shapeH: 100 }), 1920, 1080);
    expect(left.left).toBeCloseTo(192 - 108 * 0.45);
    const right = shapeBox(style({ align: "right", x: 900, shapeW: 100, shapeH: 100 }), 1000, 1080);
    expect(right.left + right.w).toBeCloseTo(900 + 108 * 0.45);
  });

  it("draws the arrow head at the right end, inside its box", () => {
    const pts = arrowPoints({ left: 0, top: 0, w: 300, h: 100 });
    expect(Math.max(...pts.map((p) => p[0]))).toBe(300);
    expect(pts.find((p) => p[0] === 300)![1]).toBe(50);
    expect(Math.min(...pts.map((p) => p[1]))).toBe(0);
  });

  it("makes a round circle whatever the frame shape, and keeps shape looks in the brand kit", () => {
    const c = shapePreset("circle", 16 / 9);
    expect(((c.shapeW! / 1000) * 1920) / ((c.shapeH! / 1000) * 1080)).toBeCloseTo(1, 1);
    const lower = shapePreset("lower", 16 / 9);
    const back = cleanLook(JSON.parse(JSON.stringify(lookOf(lower))));
    expect(back).toMatchObject({ shape: "rect", shapeW: 420, shapeFill: "#16181b", radius: 14, align: "left" });
    expect(cleanLook({ ...lookOf(lower), shape: "star", radius: 500 })).toMatchObject({ radius: 100 });
    expect(cleanLook({ ...lookOf(lower), shape: "star" })!.shape).toBeUndefined();
  });
});

describe("cinema bars", () => {
  it("leave the asked picture shape", () => {
    // 16:9 to 2.39:1: about 12.8% of the height each.
    expect(barsFor(2.39, 16 / 9)).toBe(128);
    // A frame already wider than the ratio needs none.
    expect(barsFor(1.85, 2.4)).toBe(0);
    expect(barHeight({ ...shapePreset("bars", 16 / 9) }, 1080)).toBeCloseTo(138.24, 2);
    expect(shapePreset("bars", 16 / 9).shapeFill).toBe("#000000");
  });
});
