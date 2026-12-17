import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { BURN_IN_TRACK, burnInStyle, burnInView } from "./burn-in";
import { fillTokens } from "../player/title-tokens";

const clip = (id: string, start: number, dur: number) =>
  ({ id, media: "m", start: start * S, sourceIn: 0, duration: dur * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 }) as const;
const view: ProjectView = {
  name: "t", fpsNum: 25, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
  media: [],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [clip("a", 0, 5)] },
    { id: "a1", kind: "audio", name: "A1", clips: [clip("x", 2, 10)] },
  ],
};

describe("burned-in timecode", () => {
  it("adds a timecode title on top over the whole timeline", () => {
    const v = burnInView(view, "Cut 3");
    expect(v.tracks.map((t) => t.id)).toEqual(["v1", "a1", BURN_IN_TRACK]);
    const top = v.tracks[2]!;
    expect(top.kind).toBe("video");
    expect(top.clips).toHaveLength(1);
    expect(top.clips[0]!.start).toBe(0);
    expect(top.clips[0]!.duration).toBe(12 * S);
    expect(top.clips[0]!.title?.text).toBe("Cut 3   {timecode}");
    // The project's own tracks are left as they were.
    expect(view.tracks).toHaveLength(2);
  });
  it("shows the timeline's timecode at each frame", () => {
    const v = burnInView(view);
    expect(fillTokens(v.tracks[2]!.clips[0]!.title!.text, v, 0, 12, 3.2)).toBe("00:00:03:05");
    expect(burnInStyle("  ").text).toBe("{timecode}");
  });
  it("leaves an empty timeline alone", () => {
    const empty = { ...view, tracks: [] };
    expect(burnInView(empty)).toBe(empty);
  });
});
