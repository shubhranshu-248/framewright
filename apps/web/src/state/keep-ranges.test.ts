import { describe, expect, it } from "vitest";
import { outside } from "./keep-ranges";

describe("keep ranges", () => {
  it("finds what lies outside the kept ranges", () => {
    expect(outside([[2, 4]], 10)).toEqual([
      [0, 2],
      [4, 10],
    ]);
    expect(outside([[6, 8], [0, 3], [2, 5]], 10)).toEqual([
      [5, 6],
      [8, 10],
    ]);
    expect(outside([[-1, 12]], 10)).toEqual([]);
    expect(outside([[12, 14]], 10)).toEqual([[0, 10]]);
  });
});
