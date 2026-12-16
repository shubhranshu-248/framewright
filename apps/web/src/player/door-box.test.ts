import { describe, expect, it } from "vitest";
import { revealMask, transitionMove } from "./resolve";

describe("door and box transitions", () => {
  it("doors open a full-height band from the middle", () => {
    const m = transitionMove("door", 0.5)!.reveal!;
    expect(m.shape).toBe("rect");
    expect(m.height).toBe(1000);
    expect(m.width).toBe(500);
    expect(m.x).toBe(500);
  });
  it("a box grows both ways", () => {
    const m = transitionMove("box", 0.5)!.reveal!;
    expect(m.width).toBe(500);
    expect(m.height).toBe(500);
  });
  it("starts closed and ends fully open", () => {
    expect(revealMask("box", 0).width).toBe(1);
    expect(revealMask("door", 1).width).toBe(1000);
    expect(transitionMove("box", 0.5)!.opacity).toBe(1);
  });
});
