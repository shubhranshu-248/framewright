import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { TICKER_JOIN, animateTitle, crawlX, tickerWidthPx } from "./title-anim";

const style = { text: "Breaking news\nMore at six", size: 48, color: "#fff", x: 0, y: 930, align: "left", animation: "crawl" } as unknown as TitleStyle;

describe("news ticker", () => {
  it("enters at the right edge and has just left at the left edge", () => {
    expect(crawlX(1920, 0, 10, 16 / 9)).toBe(1000);
    expect(crawlX(1920, 10, 10, 16 / 9)).toBe(-1000);
    expect(crawlX(1920, 5, 10, 16 / 9)).toBe(0);
  });

  it("moves at a steady speed", () => {
    const a = crawlX(960, 1, 10, 16 / 9) - crawlX(960, 0, 10, 16 / 9);
    const b = crawlX(960, 9, 10, 16 / 9) - crawlX(960, 8, 10, 16 / 9);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
    expect(a).toBeLessThan(0);
  });

  it("takes longer to cross a narrow vertical frame per unit of text", () => {
    // The same text is wider relative to a 9:16 frame.
    expect(crawlX(1000, 10, 10, 9 / 16)).toBeLessThan(crawlX(1000, 10, 10, 16 / 9));
  });

  it("runs the lines one after another, left-aligned", () => {
    const a = animateTitle(style, undefined, 2, 8, 10);
    expect(a.style.text).toBe(`Breaking news${TICKER_JOIN}More at six`);
    expect(a.style.align).toBe("left");
    expect(a.opacity).toBe(1);
    expect(a.style.x).toBeLessThan(1000);
    expect(tickerWidthPx(style)).toBeGreaterThan(0);
  });
});
