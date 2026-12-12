import { describe, expect, it } from "vitest";
import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { cutsFor } from "./cuts";

const c = (id: string, start: number, duration: number) => ({ id, start, duration }) as ClipView;
const view = {
  tracks: [
    { id: "v1", kind: "video", clips: [c("a", 0, 10), c("b", 10, 3), c("c", 13, 10), c("d", 30, 5)] },
    { id: "v2", kind: "video", clips: [c("x", 0, 5), c("y", 5, 5)] },
    { id: "a1", kind: "audio", clips: [c("p", 0, 5), c("q", 5, 5)] },
  ],
} as unknown as ProjectView;

describe("transitions on every cut", () => {
  it("covers every cut on the clip's track, kept within both clips", () => {
    expect(cutsFor(view, "a", [], 5)).toEqual([
      { clip: "b", length: 3 },
      { clip: "c", length: 3 },
    ]);
  });
  it("with several clips selected, covers just those, on any video track", () => {
    expect(cutsFor(view, "a", ["c", "y", "q", "a"], 1)).toEqual([
      { clip: "c", length: 1 },
      { clip: "y", length: 1 },
    ]);
  });
});
