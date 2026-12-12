import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { toEdl, toOtio } from "../export/interchange";
import { toFcpXml } from "../export/fcpxml";
import { baseName, matchMedia, parseEdl, parseFcpXml, parseOtio, parseTimeline, planImport, tcFrames } from "./timeline-import";

const clip = (o: Record<string, unknown>) => ({ dissolve: 0, sourceIn: 0, ...o });
const view = {
  name: "Trip",
  fpsNum: 25,
  fpsDen: 1,
  width: 1920,
  height: 1080,
  sampleRate: 48000,
  media: [
    { id: "a", name: "beach day.mp4", duration: 20 * S, hasVideo: true, hasAudio: true },
    { id: "b", name: "b.mp4", duration: 10 * S, hasVideo: true, hasAudio: false },
    { id: "w", name: "music.wav", duration: 30 * S, hasVideo: false, hasAudio: true },
  ],
  markers: [{ id: "m1", at: 2 * S, name: "Intro" }],
  tracks: [
    {
      id: "v1",
      kind: "video",
      name: "V1",
      clips: [
        clip({ id: "c1", media: "a", start: 0, duration: 4 * S, sourceIn: 5 * S }),
        clip({ id: "c2", media: "b", start: 4 * S, duration: 2 * S, sourceIn: 1 * S, speed: 2000, dissolve: S / 5 }),
        // Reversed: stored source in counts from the end (media 15 s to 17 s).
        clip({ id: "c3", media: "a", start: 8 * S, duration: 2 * S, sourceIn: 3 * S, reversed: true }),
      ],
    },
    { id: "v2", kind: "video", name: "V2", clips: [clip({ id: "c4", media: "b", start: S, duration: S, sourceIn: 0 })] },
    { id: "a1", kind: "audio", name: "A1", clips: [clip({ id: "s", media: "w", start: S, duration: 3 * S, sourceIn: 2 * S })] },
  ],
} as unknown as ProjectView;

type Row = [string, number, number, number, number, boolean, number];
const rows = (plan: ReturnType<typeof planImport>) =>
  plan.timeline.tracks.map((t) => [t.kind, t.clips.map((c): Row => [c.media, c.start / S, c.sourceIn / S, c.duration / S, c.speed ?? 1000, !!c.reversed, (c.dissolve ?? 0) / S])]);

const EXPECTED = [
  [
    "video",
    [
      ["a", 0, 5, 4, 1000, false, 0],
      ["b", 4, 1, 2, 2000, false, 0.2],
      ["a", 8, 3, 2, 1000, true, 0],
    ],
  ],
  ["video", [["b", 1, 0, 1, 1000, false, 0]]],
  ["audio", [["w", 1, 2, 3, 1000, false, 0]]],
];

describe("timeline import", () => {
  it("reads file names from paths and URLs", () => {
    expect(baseName("file://localhost/C:/Footage/beach%20day.mp4")).toBe("beach day.mp4");
    expect(baseName("D:\\\\cards\\\\A001.MOV")).toBe("A001.MOV");
    expect(matchMedia("BEACH DAY.MP4", view.media)?.id).toBe("a");
    expect(matchMedia("beach day.mov", view.media)?.id).toBe("a");
    expect(matchMedia("BEACHDAY", view.media)?.id).toBe("a");
    expect(matchMedia("other.mp4", view.media)).toBeNull();
    expect(tcFrames("01:00:01:05", 25)).toBe(90030);
  });

  it("round-trips Framewright's own OTIO", () => {
    const plan = planImport(parseOtio(toOtio(view)), view);
    expect(rows(plan)).toEqual(EXPECTED);
    expect(plan.missing).toEqual([]);
    expect(plan.timeline.markers).toEqual([{ at: 2 * S, name: "Intro" }]);
    expect(plan.timeline.tracks.map((t) => t.name)).toEqual(["V1 (imported)", "V2 (imported)", "A1 (imported)"]);
  });

  it("round-trips Framewright's own FCP XML", () => {
    const parsed = parseFcpXml(toFcpXml(view));
    expect(parsed.name).toBe("Trip");
    const plan = planImport(parsed, view);
    // At 2x, in/out count retimed frames: 25 source frames are written as 13, read back as 26.
    const fcp = structuredClone(EXPECTED) as typeof EXPECTED;
    (fcp[0]![1] as Row[])[1]![2] = 1.04;
    expect(rows(plan)).toEqual(fcp);
    expect(plan.timeline.markers).toEqual([{ at: 2 * S, name: "Intro" }]);
  });

  it("reads an EDL from 01:00:00:00 with speed and dissolve notes", () => {
    const plan = planImport(parseEdl(toEdl(view, "v1"), 25), view);
    expect(rows(plan)).toEqual([EXPECTED[0]]);
  });

  it("reads Premiere-style XML: -1 next to a transition, stereo copies, missing files", () => {
    const xml = `<?xml version="1.0"?><xmeml version="4"><sequence><name>Edit 1</name><rate><timebase>30</timebase><ntsc>TRUE</ntsc></rate><media>
      <video><track>
        <clipitem id="c1"><start>0</start><end>-1</end><in>0</in><out>60</out><file id="f1"><name>beach day.mp4</name><pathurl>file://localhost/Users/me/beach%20day.mp4</pathurl></file></clipitem>
        <transitionitem><start>50</start><end>70</end><alignment>center</alignment></transitionitem>
        <clipitem id="c2"><start>-1</start><end>120</end><in>30</in><out>90</out><file id="f1"/></clipitem>
        <clipitem id="c3"><start>120</start><end>150</end><in>0</in><out>30</out><file id="f9"><name>gone.mov</name></file></clipitem>
      </track></video>
      <audio>
        <track><clipitem id="a1"><start>0</start><end>60</end><in>0</in><out>60</out><file id="f1"/></clipitem></track>
        <track><clipitem id="a2"><start>0</start><end>60</end><in>0</in><out>60</out><file id="f1"/></clipitem></track>
        <track><clipitem id="a3"><start>30</start><end>90</end><in>0</in><out>60</out><file id="f2"><pathurl>music.wav</pathurl></file></clipitem></track>
        <track><clipitem id="a4"><start>30</start><end>90</end><in>0</in><out>60</out><file id="f2"/></clipitem></track>
      </audio></media></sequence></xmeml>`;
    const plan = planImport(parseFcpXml(xml), view);
    const fps = 30000 / 1001;
    expect(plan.missing).toEqual(["gone.mov"]);
    expect(plan.timeline.tracks.map((t) => [t.kind, t.clips.length])).toEqual([
      ["video", 2],
      ["audio", 1],
    ]);
    const [c1, c2] = plan.timeline.tracks[0]!.clips;
    // The cut sits in the middle of the transition, at frame 60.
    expect(Math.round((c1!.duration / S) * fps)).toBe(60);
    expect(Math.round((c2!.start / S) * fps)).toBe(60);
    expect(Math.round((c2!.dissolve! / S) * fps)).toBe(20);
    expect(plan.timeline.tracks[1]!.clips[0]!.media).toBe("w");
  });

  it("keeps clips inside their media and off each other", () => {
    const plan = planImport(
      {
        name: "",
        markers: [],
        tracks: [
          {
            kind: "video",
            name: "V1",
            clips: [
              { file: "b.mp4", start: 0, duration: 3, in: 0, speed: 1, reversed: false, dissolve: 0 },
              { file: "b.mp4", start: 2, duration: 2, in: 0, speed: 1, reversed: false, dissolve: 0.4 },
              { file: "b.mp4", start: 6, duration: 3, in: 8, speed: 1, reversed: false, dissolve: 0 },
              { file: "music.wav", start: 10, duration: 2, in: 0, speed: 1, reversed: false, dissolve: 0 },
            ],
          },
        ],
      },
      view,
    );
    expect(rows(plan)).toEqual([
      [
        "video",
        [
          ["b", 0, 0, 3, 1000, false, 0],
          // Overlapped the first clip by 1 s: starts where it ends, 1 s later in the media.
          ["b", 3, 1, 1, 1000, false, 0.4],
          // Only 2 s of media left after 8 s.
          ["b", 6, 8, 2, 1000, false, 0],
        ],
      ],
    ]);
  });

  it("picks the reader by extension", () => {
    expect(() => parseTimeline("x.fcpxml", "", 25)).toThrow(/\.otio/);
    expect(() => parseTimeline("x.xml", "<a/>", 25)).toThrow(/xmeml/);
    expect(() => parseTimeline("x.otio", "{}", 25)).toThrow(/OpenTimelineIO/);
  });
});
