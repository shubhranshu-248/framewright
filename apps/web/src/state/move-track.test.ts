import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { trackMovePlan } from "./move-track";

const c = (id: string, start: number, duration = 2) => ({ id, start, duration });
function view(): ProjectView {
  return {
    tracks: [
      { id: "v1", name: "V1", kind: "video", clips: [c("a", 0), c("b", 4)] },
      { id: "v2", name: "V2", kind: "video", clips: [c("x", 5)] },
      { id: "a1", name: "A1", kind: "audio", clips: [c("s", 0)] },
      { id: "a2", name: "A2", kind: "audio", clips: [] },
    ],
  } as unknown as ProjectView;
}

describe("move clips to another track", () => {
  it("moves video up to the higher video track and audio down", () => {
    expect(trackMovePlan(view(), ["a", "s"], -1)).toEqual({ error: "No audio track above A1" });
    expect(trackMovePlan(view(), ["a"], -1)).toEqual({ items: [{ clip: "a", track: "v2", start: 0 }] });
    expect(trackMovePlan(view(), ["s"], 1)).toEqual({ items: [{ clip: "s", track: "a2", start: 0 }] });
  });
  it("refuses when something is in the way, unless it moves too", () => {
    expect(trackMovePlan(view(), ["b"], -1)).toEqual({ error: "Something is in the way on V2" });
    expect(trackMovePlan(view(), ["x"], 1)).toEqual({ error: "Something is in the way on V1" });
    expect(trackMovePlan(view(), ["a"], 1)).toEqual({ error: "No video track below V1" });
  });
  it("refuses locked tracks", () => {
    const v = view();
    (v.tracks[1] as { locked?: boolean }).locked = true;
    expect(trackMovePlan(v, ["a"], -1)).toEqual({ error: "V2 is locked" });
  });
});
