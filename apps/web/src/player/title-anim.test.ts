import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { animateTitle, rollY } from "./title-anim";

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

describe("rolling credits", () => {
  const credits = { text: "Directed by\nAsha\n\nEdited by\nRavi", size: 54, color: "#ffffff", x: 500, y: 500, backdrop: false, animation: "roll" as const };

  it("starts below the frame and ends above it", () => {
    const h = (5 * 54 * 1.2) / 1080;
    expect(rollY(credits, 0, 10)).toBe(Math.round((1 + h / 2) * 1000));
    expect(rollY(credits, 10, 10)).toBe(Math.round((-h / 2) * 1000));
    expect(rollY(credits, 5, 10)).toBe(500);
  });

  it("moves the text, not the picture, at an even speed", () => {
    const a = animateTitle(credits, undefined, 2, 8, 10);
    const b = animateTitle(credits, undefined, 4, 6, 10);
    expect(a.opacity).toBe(1);
    expect(a.transform).toBeUndefined();
    expect(a.style.y - b.style.y).toBe(animateTitle(credits, undefined, 6, 4, 10).style.y - animateTitle(credits, undefined, 8, 2, 10).style.y);
  });
});
