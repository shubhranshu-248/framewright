import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { timecode, timelineEnd, videoAt, videoLayersAt } from "./resolve";

const view: ProjectView = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
  media: [],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [
      { id: "a", media: "m1", start: 0, sourceIn: 2 * S, duration: 5 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0 },
      { id: "b", media: "m2", start: 5 * S, sourceIn: 0, duration: 3 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0 },
    ] },
    { id: "a1", kind: "audio", name: "A1", clips: [{ id: "x", media: "m3", start: 0, sourceIn: 0, duration: 12 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0 }] },
    { id: "v2", kind: "video", name: "V2", clips: [{ id: "c", media: "m4", start: 6 * S, sourceIn: S, duration: S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0 }] },
  ],
};

describe("timeline lookup", () => {
  it("maps timeline time to source time", () => {
    expect(videoAt(view, 1)).toMatchObject({ clipId: "a", mediaId: "m1", sourceSecs: 3 });
    expect(videoAt(view, 5)).toMatchObject({ clipId: "b", sourceSecs: 0 });
  });
  it("lets the upper video track cover the lower one", () => {
    expect(videoAt(view, 6.5)).toMatchObject({ clipId: "c", sourceSecs: 1.5 });
    expect(videoAt(view, 7.5)).toMatchObject({ clipId: "b" });
  });
  it("lists every layer under the playhead, bottom first", () => {
    expect(videoLayersAt(view, 6.5).map((l) => l.clipId)).toEqual(["b", "c"]);
    expect(videoLayersAt(view, 6.5)[1]).toMatchObject({ opacity: 1, blend: "normal", sourceSecs: 1.5 });
    expect(videoLayersAt(view, 9)).toEqual([]);
  });
  it("returns null in gaps and after the end", () => {
    expect(videoAt(view, 9)).toBeNull();
    expect(timelineEnd(view)).toBe(12);
  });
  it("formats timecode at the project rate", () => {
    expect(timecode(0, 30, 1)).toBe("00:00:00:00");
    expect(timecode(61.5, 30, 1)).toBe("00:01:01:15");
    expect(timecode(3600 + 1 / 30, 30, 1)).toBe("01:00:00:01");
  });
});
