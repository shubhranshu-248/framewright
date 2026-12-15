import { describe, expect, it } from "vitest";
import { BLUR_BOX, canBlurPart } from "./blur-part";

describe("blur part", () => {
  const view = {
    media: [
      { id: "v", hasVideo: true },
      { id: "p", hasVideo: true, still: true },
      { id: "a", hasVideo: false },
    ],
    tracks: [
      { kind: "video", clips: [{ id: "c", media: "v" }, { id: "ph", media: "p" }, { id: "t", media: "", title: { text: "x" } }, { id: "f", media: "v", freeze: true }] },
      { kind: "audio", clips: [{ id: "s", media: "a" }] },
    ],
  } as never;
  const clip = (id: string) => (view as { tracks: { clips: { id: string }[] }[] }).tracks.flatMap((t) => t.clips).find((c) => c.id === id) as never;

  it("works on moving pictures only", () => {
    expect(canBlurPart(view, clip("c"))).toBe(true);
    expect(canBlurPart(view, clip("ph"))).toBe(false);
    expect(canBlurPart(view, clip("t"))).toBe(false);
    expect(canBlurPart(view, clip("f"))).toBe(false);
    expect(canBlurPart(view, clip("s"))).toBe(false);
  });

  it("starts with a centred box", () => {
    expect(BLUR_BOX).toMatchObject({ shape: "rect", x: 500, y: 500 });
  });
});
