import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { revealRange } from "./reveal";

const view = {
  media: [
    { id: "cam", name: "cam.mp4", fingerprint: "v1:a", duration: 30 * S, hasVideo: true, hasAudio: true },
    { id: "pic", name: "p.jpg", fingerprint: "v1:b", duration: 5 * S, hasVideo: true, hasAudio: false, still: true },
    { id: "nest", name: "Compound", fingerprint: "seq:s", duration: 4 * S, hasVideo: true, hasAudio: true },
  ],
  tracks: [
    {
      id: "V1",
      clips: [
        { id: "a", media: "cam", start: 0, sourceIn: 10 * S, duration: 4 * S, speed: 2000 },
        { id: "p", media: "pic", start: 4 * S, sourceIn: 0, duration: 2 * S },
        { id: "n", media: "nest", start: 6 * S, sourceIn: 0, duration: 4 * S },
        { id: "t", media: "", start: 10 * S, sourceIn: 0, duration: 4 * S, title: { text: "Hi" } },
      ],
    },
  ],
} as unknown as ProjectView;

describe("show in media", () => {
  it("marks the part of the file a clip uses, speed included", () => {
    expect(revealRange(view, "a")).toEqual({ media: "cam", markIn: 10, markOut: 18 });
    expect(revealRange(view, "p")).toEqual({ media: "pic", markIn: 0, markOut: 5 });
  });
  it("has nothing to show for titles, compound clips or unknown clips", () => {
    expect(revealRange(view, "n")).toBeNull();
    expect(revealRange(view, "t")).toBeNull();
    expect(revealRange(view, "zz")).toBeNull();
  });
});
