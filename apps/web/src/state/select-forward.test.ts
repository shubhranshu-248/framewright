import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { clipsBetween, clipsFrom } from "./select-forward";

const c = (id: string, start: number) => ({ id, start: start * S, duration: S });
const view = {
  tracks: [
    { id: "V1", clips: [c("a", 0), c("b", 5), c("c", 9)] },
    { id: "V2", locked: true, clips: [c("l", 6)] },
    { id: "A1", clips: [c("m", 4.9), c("n", 5)] },
  ],
} as unknown as ProjectView;

describe("select forward", () => {
  it("picks clips starting at or after the playhead on unlocked tracks", () => {
    expect(clipsFrom(view, 5)).toEqual(["b", "c", "n"]);
    expect(clipsFrom(view, 5, true)).toEqual(["a", "m"]);
    expect(clipsFrom(view, 100)).toEqual([]);
  });
  it("picks clips overlapping In to Out on unlocked tracks", () => {
    expect(clipsBetween(view, 5.5, 9)).toEqual(["b", "m", "n"]);
    expect(clipsBetween(view, 1, 4.9)).toEqual([]);
  });
});
