import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { cutToRoll } from "./roll-cut";

const c = (id: string, start: number, duration: number) => ({ id, start: start * S, duration: duration * S });
const view = {
  tracks: [
    { id: "V1", kind: "video", clips: [c("a", 0, 4), c("b", 4, 4), c("c", 8, 4)] },
    { id: "V2", kind: "video", clips: [c("x", 2, 2), c("y", 4, 3)] },
    { id: "A1", kind: "audio", locked: true, clips: [c("m", 0, 5), c("n", 5, 5)] },
  ],
} as unknown as ProjectView;

describe("roll the cut", () => {
  it("rolls the nearest cut, top video track first on a tie", () => {
    expect(cutToRoll(view, null, 4.2 * S)).toEqual({ left: "x", at: 4 * S });
    expect(cutToRoll(view, null, 7.5 * S)).toEqual({ left: "b", at: 8 * S });
    expect(cutToRoll(view, null, 2 * S)).toBeNull();
  });

  it("skips locked tracks and prefers the selected clip's edges", () => {
    expect(cutToRoll(view, null, 5.1 * S)).toBeNull();
    expect(cutToRoll(view, "b", 4.2 * S)).toEqual({ left: "a", at: 4 * S });
    expect(cutToRoll(view, "b", 7 * S)).toEqual({ left: "b", at: 8 * S });
    expect(cutToRoll(view, "c", 1 * S)).toEqual({ left: "b", at: 8 * S });
  });
});
