import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, IDENTITY_TRANSFORM, type ProjectView } from "@framewright/engine-wasm";
import { fillable, otherShapes, reshapeView, versionName, versionSize } from "./versions";

const clip = (o: Record<string, unknown>) => ({ dissolve: 0, sourceIn: 0, start: 0, duration: 2 * S, ...o });
const view = {
  name: "Trip",
  fpsNum: 25,
  fpsDen: 1,
  width: 1920,
  height: 1080,
  media: [
    { id: "a", name: "wide.mp4", duration: 20 * S, hasVideo: true, hasAudio: true },
    { id: "p", name: "photo.jpg", duration: 5 * S, hasVideo: true, hasAudio: false, still: true },
    { id: "w", name: "music.wav", duration: 30 * S, hasVideo: false, hasAudio: true },
  ],
  tracks: [
    {
      id: "v1",
      kind: "video",
      name: "V1",
      clips: [
        clip({ id: "c1", media: "a" }),
        clip({ id: "c2", media: "p", start: 2 * S }),
        clip({ id: "pip", media: "a", start: 4 * S, transform: { ...IDENTITY_TRANSFORM, scale: 400, x: 300 } }),
      ],
    },
    { id: "v2", kind: "video", name: "V2", clips: [clip({ id: "t", media: "", title: { text: "Hi" } }), clip({ id: "adj", media: "", adjustment: true, start: 3 * S })] },
    { id: "a1", kind: "audio", name: "A1", clips: [clip({ id: "s", media: "w" })] },
  ],
} as unknown as ProjectView;

describe("versions from one edit", () => {
  it("sizes each shape from the short side", () => {
    expect(versionSize({ width: 1920, height: 1080 }, "vertical")).toEqual({ width: 1080, height: 1920 });
    expect(versionSize({ width: 1920, height: 1080 }, "square")).toEqual({ width: 1080, height: 1080 });
    expect(versionSize({ width: 1080, height: 1920 }, "landscape")).toEqual({ width: 1920, height: 1080 });
    expect(versionSize({ width: 1280, height: 720 }, "vertical")).toEqual({ width: 720, height: 1280 });
    expect(versionSize({ width: 853, height: 481 }, "vertical")).toEqual({ width: 482, height: 856 });
    expect(otherShapes(view).map((s) => s.shape)).toEqual(["vertical", "square"]);
    expect(versionName("Trip", "vertical")).toBe("Trip (vertical)");
  });

  it("fills only pictures placed as they come", () => {
    const ids = view.tracks.flatMap((t) => t.clips.filter((c) => fillable(view, c)).map((c) => c.id));
    expect(ids).toEqual(["c1", "c2"]);
  });

  it("enlarges pictures to fill the new frame, centred or following the action", () => {
    const aspects = new Map([
      ["a", 16 / 9],
      ["p", 3 / 2],
    ]);
    const keys = new Map([["c2", [{ at: 0, transform: { ...IDENTITY_TRANSFORM, scale: 2000, x: -120 } }]]]);
    const v = reshapeView(view, { width: 1080, height: 1920 }, aspects, keys);
    expect([v.width, v.height]).toEqual([1080, 1920]);
    const [c1, c2, pip] = v.tracks[0]!.clips;
    // 16:9 in 9:16 is (16/9) / (9/16) = 3.16x.
    expect(c1!.transform).toEqual({ ...IDENTITY_TRANSFORM, scale: 3160 });
    expect(c2!.transformKeys).toEqual(keys.get("c2"));
    expect(pip).toBe(view.tracks[0]!.clips[2]);
    expect(v.tracks[1]).toEqual(view.tracks[1]);
    expect(v.tracks[2]).toBe(view.tracks[2]);
    // The project's own view is untouched.
    expect(view.width).toBe(1920);
    expect(view.tracks[0]!.clips[0]!.transform).toBeUndefined();
  });

  it("leaves a picture alone when its shape already fills the frame or is unknown", () => {
    const v = reshapeView(view, { width: 1080, height: 1080 }, new Map([["p", 1]]));
    expect(v.tracks[0]!.clips[0]!.transform).toBeUndefined();
    expect(v.tracks[0]!.clips[1]!.transform).toBeUndefined();
  });
});
