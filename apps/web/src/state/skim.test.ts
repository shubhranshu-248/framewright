import { describe, expect, it } from "vitest";
import { skimFraction, skimTime } from "./skim";

describe("pool skimming", () => {
  it("maps the pointer across the picture onto the file", () => {
    expect(skimTime(100, 100, 48, 20)).toBe(0);
    expect(skimTime(124, 100, 48, 20)).toBe(10);
    expect(skimTime(148, 100, 48, 20)).toBe(20);
  });
  it("stays inside the file", () => {
    expect(skimTime(90, 100, 48, 20)).toBe(0);
    expect(skimTime(400, 100, 48, 20)).toBe(20);
    expect(skimTime(120, 100, 0, 20)).toBe(0);
    expect(skimTime(120, 100, 48, 0)).toBe(0);
    expect(skimFraction(5, 20)).toBe(0.25);
    expect(skimFraction(50, 20)).toBe(1);
  });
});
