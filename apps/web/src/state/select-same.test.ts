import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { sameFileClips } from "./select-same";

const c = (id: string, media: string, start: number, extra = {}) => ({ id, media, start: start * S, duration: S, ...extra });
const view = {
  tracks: [
    { id: "V1", clips: [c("a", "cam", 0), c("b", "screen", 2), c("c", "cam", 6)] },
    { id: "V2", clips: [c("t", "", 1, { title: { text: "Hi" } }), c("d", "cam", 3)] },
    { id: "V3", locked: true, clips: [c("l", "cam", 8)] },
    { id: "A1", clips: [c("s", "cam", 0)] },
  ],
} as unknown as ProjectView;

describe("select clips from the same file", () => {
  it("finds every clip of the file on unlocked tracks, in timeline order", () => {
    expect(sameFileClips(view, ["c"])).toEqual(["a", "s", "d", "c"]);
  });

  it("covers every file of a mixed selection", () => {
    expect(sameFileClips(view, ["a", "b"])).toEqual(["a", "s", "b", "d", "c"]);
  });

  it("matches nothing for a title", () => {
    expect(sameFileClips(view, ["t"])).toEqual([]);
    expect(sameFileClips(view, [])).toEqual([]);
  });
});
