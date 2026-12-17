import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S } from "@framewright/engine-wasm";
import { extendPlan } from "./extend-edit";

const c = { start: 4 * S, duration: 6 * S };

describe("extend edit", () => {
  it("stretches the end out to a later playhead", () => {
    expect(extendPlan(c, 12 * S)).toEqual({ edge: "tail", delta: 2 * S });
  });
  it("reaches the start back to an earlier playhead", () => {
    expect(extendPlan(c, 1 * S)).toEqual({ edge: "head", delta: -3 * S });
  });
  it("trims the nearer edge in when the playhead is inside", () => {
    expect(extendPlan(c, 5 * S)).toEqual({ edge: "head", delta: 1 * S });
    expect(extendPlan(c, 9 * S)).toEqual({ edge: "tail", delta: -1 * S });
  });
  it("does nothing on an edge", () => {
    expect(extendPlan(c, 4 * S)).toBeNull();
    expect(extendPlan(c, 10 * S)).toBeNull();
  });
});
