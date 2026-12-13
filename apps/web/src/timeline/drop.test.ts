import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { dropPlan } from "./drop";

const S = 705_600_000;
const clip = (id: string, start: number, len: number) => ({ id, media: "cam", start: start * S, sourceIn: 0, duration: len * S, opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 });
const view = {
  media: [
    { id: "cam", name: "cam.mp4", fingerprint: "v1:a", duration: 5 * S, hasVideo: true, hasAudio: true, still: false },
    { id: "song", name: "song.wav", fingerprint: "v1:b", duration: 8 * S, hasVideo: false, hasAudio: true, still: false },
  ],
  tracks: [
    { id: "V1", kind: "video", name: "V1", clips: [clip("a", 0, 10)] },
    { id: "V2", kind: "video", name: "V2", clips: [] },
    { id: "A1", kind: "audio", name: "A1", clips: [] },
  ],
} as unknown as ProjectView;

describe("dropPlan", () => {
  it("lands where dropped when the track is free there", () => {
    expect(dropPlan(view, "cam", "V1", 12 * S)).toEqual({ track: "V1", kind: "video", start: 12 * S, duration: 5 * S });
  });
  it("goes to the nearest free track of its kind instead of covering a clip", () => {
    expect(dropPlan(view, "cam", "V1", 3 * S)?.track).toBe("V2");
  });
  it("puts sound on an audio track even when dropped over video", () => {
    expect(dropPlan(view, "song", "V1", 2 * S)).toMatchObject({ track: "A1", kind: "audio", start: 2 * S });
  });
  it("asks for a new track when no track of its kind is free, and never starts before zero", () => {
    const full = { ...view, tracks: [view.tracks[0]!] } as ProjectView;
    expect(dropPlan(full, "cam", "V1", -S)).toEqual({ track: null, kind: "video", start: 0, duration: 5 * S });
    expect(dropPlan(view, "nope", "V1", 0)).toBeNull();
  });
});
