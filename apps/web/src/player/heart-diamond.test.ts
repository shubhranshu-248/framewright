import { describe, expect, it } from "vitest";
import { heartDistance, maskAt, maskUniform } from "./compositor";
import { revealMask, transitionMove } from "./resolve";

describe("heart and diamond reveals", () => {
  it("numbers the shapes for the shader", () => {
    expect(maskUniform(revealMask("diamond", 0.5))[5]).toBe(2);
    expect(maskUniform(revealMask("heart", 0.5))[5]).toBe(3);
  });
  it("a heart holds its middle and lobes, not the corners below the lobes", () => {
    expect(heartDistance(0, 0)).toBeLessThan(0);
    expect(heartDistance(0.5, 0.6)).toBeLessThan(0);
    expect(heartDistance(0.9, -0.8)).toBeGreaterThan(0);
    expect(heartDistance(0, -0.95)).toBeLessThan(0.05);
  });
  it("a diamond keeps its middle and loses its corners", () => {
    const m = revealMask("diamond", 0.25);
    expect(maskAt([0.5, 0.5], m, 9 / 16)).toBe(1);
    expect(maskAt([0.02, 0.02], m, 9 / 16)).toBe(0);
  });
  it("both cover the whole frame at the end", () => {
    for (const kind of ["diamond", "heart"] as const) {
      const m = transitionMove(kind, 1)!.reveal!;
      for (const uv of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) expect(maskAt(uv, m, 9 / 16), `${kind} ${uv}`).toBeGreaterThan(0.99);
    }
  });
});

describe("square reveals", () => {
  it("make hearts and diamonds as tall as they are wide on screen, and leave boxes alone", async () => {
    const { squareReveal } = await import("./resolve");
    expect(squareReveal(revealMask("heart", 0.5), 16 / 9).height).toBe(Math.round(1600 * (16 / 9)));
    expect(squareReveal(revealMask("box", 0.5), 16 / 9).height).toBe(500);
  });
});
