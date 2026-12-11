import { describe, expect, it } from "vitest";
import { frameSpan } from "./render";

describe("export range", () => {
  it("covers the whole timeline by default", () => {
    expect(frameSpan(6, 30)).toEqual({ first: 0, count: 180 });
  });
  it("starts and ends on frames inside the range", () => {
    expect(frameSpan(6, 30, { from: 1, to: 3 })).toEqual({ first: 30, count: 60 });
    expect(frameSpan(6, 30, { from: 1.01, to: 2.99 })).toEqual({ first: 30, count: 60 });
  });
  it("clamps to the timeline and refuses an empty range", () => {
    expect(frameSpan(6, 30, { from: 5, to: 99 })).toEqual({ first: 150, count: 30 });
    expect(frameSpan(6, 30, { from: 4, to: 2 }).count).toBe(0);
  });
});
