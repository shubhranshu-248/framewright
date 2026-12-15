import { describe, expect, it, vi } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { glowOf, glowPasses } from "./title";

const style = (glow?: number): TitleStyle => ({ text: "OPEN", size: 96, color: "#ff4fd8", x: 500, y: 500, backdrop: false, ...(glow === undefined ? {} : { glow }) });

describe("neon glow", () => {
  it("is off unless set, and kept in 0..1", () => {
    expect(glowOf(style())).toBe(0);
    expect(glowOf(style(80))).toBeCloseTo(0.8);
    expect(glowOf(style(400))).toBe(1);
  });

  it("paints wide then tight halos in the text's own colour", () => {
    const blurs: number[] = [];
    const ctx = { save: vi.fn(), restore: vi.fn(), globalAlpha: 1, shadowBlur: 0, shadowColor: "", shadowOffsetX: 3, shadowOffsetY: 3, fillStyle: "", strokeStyle: "" } as unknown as CanvasRenderingContext2D;
    const paint = vi.fn(() => {
      blurs.push(ctx.shadowBlur);
      expect(ctx.shadowColor).toBe("#ff4fd8");
      expect(ctx.shadowOffsetY).toBe(0);
    });
    glowPasses(ctx, style(100), 100, paint);
    expect(paint).toHaveBeenCalledTimes(3);
    expect(blurs[0]).toBeGreaterThan(blurs[2]!);
    expect(ctx.globalAlpha).toBeCloseTo(1);
    glowPasses(ctx, style(0), 100, paint);
    expect(paint).toHaveBeenCalledTimes(3);
  });
});
