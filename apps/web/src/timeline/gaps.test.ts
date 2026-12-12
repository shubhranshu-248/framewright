import { describe, expect, it } from "vitest";
import type { ClipView } from "@framewright/engine-wasm";
import { closeGapsPlan } from "./gaps";

const c = (id: string, start: number, duration: number) => ({ id, start, duration }) as ClipView;

describe("close gaps", () => {
  it("packs clips from zero and lists only the ones that move", () => {
    expect(closeGapsPlan({ id: "t", clips: [c("b", 10, 5), c("a", 0, 4), c("d", 30, 1)] })).toEqual([
      { clip: "b", track: "t", start: 4 },
      { clip: "d", track: "t", start: 9 },
    ]);
    expect(closeGapsPlan({ id: "t", clips: [c("a", 0, 4), c("b", 4, 2)] })).toEqual([]);
  });
});
