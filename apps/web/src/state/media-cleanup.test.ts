import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, ProjectSession, factoryFrom, type ProjectView } from "@framewright/engine-wasm";
import { removableMedia } from "./media-cleanup";

const wasm = createRequire(import.meta.url)("../../../../packages/engine-wasm/pkg-node/fw_wasm.js");
const factory = factoryFrom(wasm.Project);

describe("remove unused media", () => {
  it("keeps media used on the timeline, inside compound clips, and the compound clips themselves", () => {
    const view = {
      media: [
        { id: "a", fingerprint: "fp-a" },
        { id: "b", fingerprint: "fp-b" },
        { id: "c", fingerprint: "fp-c" },
        { id: "s", fingerprint: "seq:1" },
      ],
      tracks: [{ id: "v1", kind: "video", clips: [{ id: "x", media: "a" }] }],
      sequences: [{ id: "1", tracks: [{ id: "q", kind: "video", clips: [{ id: "y", media: "b" }] }] }],
    } as unknown as ProjectView;
    expect(removableMedia(view).map((m) => m.id)).toEqual(["c"]);
  });

  it("removes them in one undo step", () => {
    const s = ProjectSession.create(factory);
    const used = s.addMedia({ name: "used.mp4", fingerprint: "fp-u", duration: 4 * S, hasVideo: true, hasAudio: false });
    s.addMedia({ name: "spare.mp4", fingerprint: "fp-s", duration: 4 * S, hasVideo: true, hasAudio: false });
    s.addMedia({ name: "song.mp3", fingerprint: "fp-m", duration: 4 * S, hasVideo: false, hasAudio: true });
    s.appendToTimeline(used);
    const gone = removableMedia(s.view());
    expect(gone.map((m) => m.name)).toEqual(["spare.mp4", "song.mp3"]);
    expect(s.removeMediaMany(gone.map((m) => m.id))).toBe(2);
    expect(s.view().media.map((m) => m.name)).toEqual(["used.mp4"]);
    expect(s.undo()).toBe("Remove unused media");
    expect(s.view().media).toHaveLength(3);
  });
});
