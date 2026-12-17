import { describe, expect, it } from "vitest";
import { repeatTarget } from "./repeat-clip";

describe("repeat clip target", () => {
  it("prefers the Out point, then the playhead, then the end", () => {
    expect(repeatTarget(2, 8, 5, 10)).toEqual({ to: 8, what: "the Out point" });
    expect(repeatTarget(2, 1, 5, 10)).toEqual({ to: 5, what: "the playhead" });
    expect(repeatTarget(2, null, 1, 10)).toEqual({ to: 10, what: "the end of the timeline" });
    expect(repeatTarget(10, null, 3, 10)).toBeNull();
  });
});
