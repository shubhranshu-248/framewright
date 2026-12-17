import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { fadePlan } from "./fade-to-playhead";

const c = (id: string, start: number, duration: number, fadeIn = 0, fadeOut = 0) => ({ id, start: start * S, duration: duration * S, fadeIn: fadeIn * S, fadeOut: fadeOut * S });
const view = {
  tracks: [
    { id: "V1", kind: "video", clips: [c("a", 0, 10, 0, 6)] },
    { id: "V2", kind: "video", locked: true, clips: [c("l", 0, 10)] },
    { id: "A1", kind: "audio", clips: [c("m", 2, 20, 1, 1)] },
  ],
} as unknown as ProjectView;

describe("fade to the playhead", () => {
  it("fades every unlocked clip under the playhead, keeping the other fade when it fits", () => {
    expect(fadePlan(view, [], 3 * S, "in")).toEqual([
      { clip: "a", fadeIn: 3 * S, fadeOut: 6 * S },
      { clip: "m", fadeIn: 1 * S, fadeOut: 1 * S },
    ]);
  });

  it("shortens the other fade when the new one would overlap it", () => {
    expect(fadePlan(view, [], 5 * S, "in")[0]).toEqual({ clip: "a", fadeIn: 5 * S, fadeOut: 5 * S });
    expect(fadePlan(view, [], 8 * S, "out")).toEqual([
      { clip: "a", fadeIn: 0, fadeOut: 2 * S },
      { clip: "m", fadeIn: 1 * S, fadeOut: 14 * S },
    ]);
  });

  it("uses only the selected clips under the playhead when there are any", () => {
    expect(fadePlan(view, ["m"], 4 * S, "out")).toEqual([{ clip: "m", fadeIn: 1 * S, fadeOut: 18 * S }]);
    expect(fadePlan(view, ["x"], 4 * S, "out")).toHaveLength(2);
    expect(fadePlan(view, [], 30 * S, "in")).toEqual([]);
  });
});
