import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { clipIndex, findClips } from "./find-clip";

const view = {
  media: [
    { id: "m1", name: "C0001.MP4" },
    { id: "m2", name: "music.mp3" },
  ],
  tracks: [
    {
      name: "V1",
      clips: [
        { id: "b", media: "m1", start: 5 * S, duration: S, name: "Interview A" },
        { id: "a", media: "m1", start: 0, duration: 5 * S },
      ],
    },
    { name: "A1", clips: [{ id: "c", media: "m2", start: 0, duration: 9 * S }] },
  ],
} as unknown as ProjectView;

describe("find clip", () => {
  it("lists clips in time order with their own names and files", () => {
    const list = clipIndex(view);
    expect(list.map((c) => c.id)).toEqual(["c", "a", "b"]);
    expect(list[2]).toMatchObject({ label: "Interview A", file: "C0001.MP4", start: 5, end: 6 });
    expect(list[1]).toMatchObject({ label: "C0001.MP4", file: "" });
  });

  it("matches every word in name, file or track", () => {
    const list = clipIndex(view);
    expect(findClips(list, "interview").map((c) => c.id)).toEqual(["b"]);
    expect(findClips(list, "c0001").map((c) => c.id)).toEqual(["a", "b"]);
    expect(findClips(list, "a1 music").map((c) => c.id)).toEqual(["c"]);
    expect(findClips(list, "")).toHaveLength(3);
    expect(findClips(list, "nothing here")).toEqual([]);
  });
});
