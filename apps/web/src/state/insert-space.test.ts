import { describe, expect, it } from "vitest";
import { DEFAULT_SPACE_SECS, spaceTarget } from "./insert-space";

describe("insert space", () => {
  it("uses In..Out when both are marked", () => {
    expect(spaceTarget([2, 5], 9)).toEqual({ at: 2, span: 3, what: "between In and Out" });
  });
  it("falls back to the default length at the playhead", () => {
    expect(spaceTarget(null, 4)).toEqual({ at: 4, span: DEFAULT_SPACE_SECS, what: "at the playhead" });
    expect(spaceTarget([3, 3], -1)).toEqual({ at: 0, span: DEFAULT_SPACE_SECS, what: "at the playhead" });
  });
});
