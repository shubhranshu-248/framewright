import { describe, expect, it } from "vitest";
import { markedRange, useSource } from "./source";

describe("source marks", () => {
  it("uses the whole file until marked, and clamps marks", () => {
    expect(markedRange(null, null, 10)).toEqual({ from: 0, to: 10 });
    expect(markedRange(2, null, 10)).toEqual({ from: 2, to: 10 });
    expect(markedRange(2, 4, 10)).toEqual({ from: 2, to: 4 });
    expect(markedRange(-1, 40, 10)).toEqual({ from: 0, to: 10 });
    // An Out before the In is ignored rather than making an empty clip.
    expect(markedRange(5, 3, 10)).toEqual({ from: 0, to: 10 });
  });
  it("clears marks when another file is shown", () => {
    useSource.getState().show("a");
    useSource.getState().mark("in", 2);
    useSource.getState().show("a");
    expect(useSource.getState().markIn).toBe(2);
    useSource.getState().show("b");
    expect(useSource.getState().markIn).toBeNull();
  });
});
