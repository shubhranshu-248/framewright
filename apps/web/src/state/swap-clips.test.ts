import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { swapPlan } from "./swap-clips";

const c = (id: string, start: number, duration: number) => ({ id, start, duration });
const view = {
  tracks: [
    { id: "V1", clips: [c("b", 10, 5), c("a", 0, 10), c("d", 20, 3)] },
    { id: "V2", locked: true, clips: [c("l", 0, 4), c("m", 4, 4)] },
  ],
} as unknown as ProjectView;

describe("swap clips", () => {
  it("swaps touching clips in place", () => {
    expect(swapPlan(view, "a", 1)).toEqual([
      { clip: "b", track: "V1", start: 0 },
      { clip: "a", track: "V1", start: 5 },
    ]);
    expect(swapPlan(view, "b", -1)).toEqual(swapPlan(view, "a", 1));
  });

  it("keeps the space between the two clips", () => {
    expect(swapPlan(view, "b", 1)).toEqual([
      { clip: "d", track: "V1", start: 10 },
      { clip: "b", track: "V1", start: 18 },
    ]);
  });

  it("does nothing at the ends, on locked tracks or for unknown clips", () => {
    expect(swapPlan(view, "a", -1)).toBeNull();
    expect(swapPlan(view, "d", 1)).toBeNull();
    expect(swapPlan(view, "l", 1)).toBeNull();
    expect(swapPlan(view, "zz", 1)).toBeNull();
  });
});
