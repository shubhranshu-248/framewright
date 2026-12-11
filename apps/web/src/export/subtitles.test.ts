import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { parseSubtitles } from "../state/subtitles";
import { defaultTitleTrack, subtitleFile, titleTracks } from "./subtitles";

const title = (text: string) => ({ text, size: 54, color: "#ffffff", x: 500, y: 880, backdrop: false });
const view = {
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [{ id: "a", start: 0, duration: 10 * S, media: "m" }] },
    {
      id: "v2",
      kind: "video",
      name: "Subtitles",
      clips: [
        { id: "c2", start: 3 * S, duration: 1.25 * S, media: "", title: title("Second\nline") },
        { id: "c1", start: S / 2, duration: 2 * S, media: "", title: title("First") },
      ],
    },
    { id: "v3", kind: "video", name: "V3", clips: [{ id: "t", start: 0, duration: S, media: "", title: title("Logo") }] },
  ],
} as unknown as ProjectView;

describe("subtitle export", () => {
  it("lists title tracks and picks the Subtitles one", () => {
    expect(titleTracks(view).map((t) => [t.id, t.count])).toEqual([["v2", 2], ["v3", 1]]);
    expect(defaultTitleTrack(view)).toBe("v2");
  });

  it("writes SubRip in time order", () => {
    expect(subtitleFile(view, "v2", "srt")).toBe(
      "1\n00:00:00,500 --> 00:00:02,500\nFirst\n\n2\n00:00:03,000 --> 00:00:04,250\nSecond\nline\n",
    );
  });

  it("writes WebVTT trimmed to an export range", () => {
    expect(subtitleFile(view, "v2", "vtt", 2 * S, 4 * S)).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:00:00.500\nFirst\n\n00:00:01.000 --> 00:00:02.000\nSecond\nline\n",
    );
  });

  it("round-trips through the importer", () => {
    const cues = parseSubtitles(subtitleFile(view, "v2", "srt"));
    expect(cues.map((c) => [c.start / S, c.duration / S, c.text])).toEqual([
      [0.5, 2, "First"],
      [3, 1.25, "Second\nline"],
    ]);
  });
});
