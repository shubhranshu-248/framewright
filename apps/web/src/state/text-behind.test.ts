import { describe, expect, it } from "vitest";
import { pictureUnder } from "./text-behind";

const clip = (id: string, start: number, duration: number, extra: object = {}) => ({ id, start, duration, media: "m", ...extra }) as never;

describe("text behind subject", () => {
  it("finds the top-most picture clip below the title", () => {
    const view = {
      media: [
        { id: "m", hasVideo: true },
        { id: "photo", hasVideo: true, still: true },
      ],
      tracks: [
        { id: "v1", kind: "video", clips: [clip("a", 0, 100)] },
        { id: "v2", kind: "video", clips: [clip("b", 50, 100), clip("p", 0, 40, { media: "photo" })] },
        { id: "v3", kind: "video", clips: [clip("t", 60, 20, { title: { text: "Hi" }, media: "" })] },
      ],
    } as never;
    expect(pictureUnder(view, "t")?.id).toBe("b");
  });

  it("skips photos and hidden tracks, and needs a picture below", () => {
    const view = {
      media: [
        { id: "m", hasVideo: true },
        { id: "photo", hasVideo: true, still: true },
      ],
      tracks: [
        { id: "v1", kind: "video", clips: [clip("a", 0, 100)] },
        { id: "v2", kind: "video", hidden: true, clips: [clip("b", 0, 100)] },
        { id: "v3", kind: "video", clips: [clip("p", 0, 100, { media: "photo" })] },
        { id: "v4", kind: "video", clips: [clip("t", 10, 20, { title: { text: "Hi" }, media: "" })] },
      ],
    } as never;
    expect(pictureUnder(view, "t")?.id).toBe("a");
    const bare = { media: [], tracks: [{ id: "v1", kind: "video", clips: [clip("t", 0, 10, { title: { text: "x" } })] }] } as never;
    expect(pictureUnder(bare, "t")).toBeNull();
  });
});
