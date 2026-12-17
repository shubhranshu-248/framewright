import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { markClipSpan } from "./mark-clip";

const c = (id: string, start: number, duration: number) => ({ id, start: start * S, duration: duration * S });
const view = {
  tracks: [
    { id: "V1", kind: "video", clips: [c("a", 0, 4), c("b", 4, 6)] },
    { id: "V2", kind: "video", clips: [c("t", 5, 2)] },
    { id: "A1", kind: "audio", clips: [c("m", 0, 20)] },
  ],
} as unknown as ProjectView;

describe("mark clip", () => {
  it("marks around the selected clips", () => {
    expect(markClipSpan(view, ["b"], 0)).toEqual([4, 10]);
    expect(markClipSpan(view, ["a", "t"], 0)).toEqual([0, 7]);
  });

  it("otherwise marks the clip under the playhead, top video track first", () => {
    expect(markClipSpan(view, [], 6)).toEqual([5, 7]);
    expect(markClipSpan(view, [], 8)).toEqual([4, 10]);
    expect(markClipSpan(view, [], 15)).toEqual([0, 20]);
    expect(markClipSpan(view, [], 25)).toBeNull();
  });
});
