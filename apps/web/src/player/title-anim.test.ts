import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { animateTitle } from "./title-anim";

const style: TitleStyle = { text: "Hello", size: 96, color: "#ffffff", x: 500, y: 500, backdrop: false, animation: "fade" };

describe("title animation", () => {
  it("leaves a still title alone", () => {
    const r = animateTitle({ ...style, animation: "none" }, undefined, 0, 5, 5);
    expect(r.opacity).toBe(1);
    expect(r.style.text).toBe("Hello");
  });
  it("fades on and off over half a second", () => {
    expect(animateTitle(style, undefined, 0, 5, 5).opacity).toBe(0);
    expect(animateTitle(style, undefined, 2, 3, 5).opacity).toBe(1);
    expect(animateTitle(style, undefined, 4.9, 0.1, 5).opacity).toBeLessThan(1);
    expect(animateTitle(style, undefined, 5, 0, 5).opacity).toBe(0);
  });
  it("rises from below and settles", () => {
    const start = animateTitle({ ...style, animation: "rise" }, undefined, 0, 5, 5).transform!;
    const mid = animateTitle({ ...style, animation: "rise" }, undefined, 2, 3, 5).transform!;
    expect(start.y).toBe(-60);
    expect(mid.y).toBe(0);
  });
  it("pops in from smaller", () => {
    expect(animateTitle({ ...style, animation: "pop" }, undefined, 0, 5, 5).transform!.scale).toBe(600);
    expect(animateTitle({ ...style, animation: "pop" }, undefined, 2, 3, 5).transform!.scale).toBe(1000);
  });
  it("types letters on, whole graphemes at a time", () => {
    const t = { ...style, animation: "type" as const, text: "नमस्ते" };
    expect(animateTitle(t, undefined, 0, 5, 5).style.text).toBe("");
    const part = animateTitle(t, undefined, 0.06, 4.9, 5).style.text;
    expect(t.text.startsWith(part)).toBe(true);
    expect(part.length).toBeGreaterThan(0);
    expect(animateTitle(t, undefined, 3, 2, 5).style.text).toBe("नमस्ते");
  });
});
