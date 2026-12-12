import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { edlTimecode, edlTracks, reelName, sourceFrames, toEdl, toFrames, toOtio } from "./interchange";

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
    { id: "b", name: "b.mp4", duration: 10 * S, hasVideo: true, hasAudio: true },
  ],
  markers: [{ id: "m1", at: 2 * S, name: "Intro" }],
  tracks: [
    { id: "v2", kind: "video", name: "V2", clips: [clip({ id: "t", media: "", start: 0, duration: S, title: { text: "Hello\nthere" } })] },
    {
      id: "v1",
      kind: "video",
      name: "V1",
      clips: [
        clip({ id: "c2", media: "b", start: 6 * S, duration: 2 * S, sourceIn: 1 * S, speed: 2000, dissolve: S / 5 }),
        clip({ id: "c1", media: "a", start: 0, duration: 4 * S, sourceIn: 5 * S }),
        clip({ id: "c3", media: "a", start: 8 * S, duration: 2 * S, sourceIn: 3 * S, reversed: true }),
      ],
    },
    { id: "a1", kind: "audio", name: "A1", clips: [clip({ id: "s", media: "a", start: S, duration: 3 * S })] },
  ],
} as unknown as ProjectView;

describe("interchange", () => {
  it("counts frames and writes timecode", () => {
    expect(toFrames(2 * S, view)).toBe(50);
    expect(edlTimecode(25 * 3600 + 25 * 61 + 3, 25)).toBe("01:01:01:03");
    expect(edlTimecode(30, 29.97)).toBe("00:00:01:00");
    expect(reelName("beach day.mp4")).toBe("BEACHDAY");
    expect(reelName("---.mov")).toBe("AX");
  });

  it("maps reversed and fast clips to real media frames", () => {
    const [c2, , c3] = view.tracks[1]!.clips;
    expect(sourceFrames(c2!, view.media[1], view)).toEqual({ start: 25, length: 100 });
    // Reversed: plays 2 s backwards from 3 s before the end of a 20 s file: media 15 s to 17 s.
    expect(sourceFrames(c3!, view.media[0], view)).toEqual({ start: 375, length: 50 });
  });

  it("writes an OTIO timeline with gaps, a dissolve, speed and markers", () => {
    const otio = JSON.parse(toOtio(view));
    expect(otio.OTIO_SCHEMA).toBe("Timeline.1");
    const tracks = otio.tracks.children;
    expect(tracks.map((t: { name: string; kind: string }) => `${t.kind}:${t.name}`)).toEqual(["Video:V1", "Video:V2", "Audio:V1 sound", "Audio:A1"]);
    const v1 = tracks[0].children;
    expect(v1.map((c: { OTIO_SCHEMA: string }) => c.OTIO_SCHEMA)).toEqual(["Clip.2", "Gap.1", "Clip.2", "Clip.2"]);
    expect(v1[0].source_range.start_time.value).toBe(125);
    expect(v1[0].source_range.duration.value).toBe(100);
    expect(v1[0].media_references.DEFAULT_MEDIA.target_url).toBe("beach%20day.mp4");
    expect(v1[1].source_range.duration.value).toBe(50);
    expect(v1[2].effects[0]).toMatchObject({ OTIO_SCHEMA: "LinearTimeWarp.1", time_scalar: 2 });
    expect(v1[3].effects[0]).toMatchObject({ time_scalar: -1 });
    expect(tracks[1].children[0].name).toBe("Hello");
    expect(tracks[1].children[0].media_references.DEFAULT_MEDIA.OTIO_SCHEMA).toBe("MissingReference.1");
    expect(tracks[2].children.map((c: { OTIO_SCHEMA: string }) => c.OTIO_SCHEMA)).toEqual(["Clip.2", "Gap.1", "Clip.2", "Clip.2"]);
    expect(tracks[3].children[0].OTIO_SCHEMA).toBe("Gap.1");
    expect(tracks[3].children[1].source_range.duration.value).toBe(75);
    expect(otio.tracks.markers[0]).toMatchObject({ name: "Intro", marked_range: { start_time: { value: 50 } } });
  });

  it("puts a dissolve between clips that touch", () => {
    const touching = {
      ...view,
      tracks: [{ id: "v", kind: "video", name: "V1", clips: [clip({ id: "x", media: "a", start: 0, duration: 2 * S }), clip({ id: "y", media: "b", start: 2 * S, duration: 2 * S, dissolve: S / 2 })] }],
    } as unknown as ProjectView;
    const kids = JSON.parse(toOtio(touching)).tracks.children[0].children;
    expect(kids.map((c: { OTIO_SCHEMA: string }) => c.OTIO_SCHEMA)).toEqual(["Clip.2", "Transition.1", "Clip.2"]);
    expect(kids[1].out_offset.value).toBe(13);
  });

  it("writes a CMX 3600 EDL of one track", () => {
    expect(edlTracks(view).map((t) => t.id)).toEqual(["v1"]);
    const edl = toEdl(view, "v1").split("\n");
    expect(edl[0]).toBe("TITLE: TRIP");
    expect(edl[1]).toBe("FCM: NON-DROP FRAME");
    expect(edl[3]).toBe("001  BEACHDAY V     C        00:00:05:00 00:00:09:00 01:00:00:00 01:00:04:00");
    expect(edl[4]).toBe("* FROM CLIP NAME: beach day.mp4");
    expect(edl[6]).toBe("002  B        V     C        00:00:01:00 00:00:05:00 01:00:06:00 01:00:08:00");
    expect(edl[7]).toBe("M2   B               50.0                00:00:01:00");
    expect(edl).toContain("* DISSOLVE IN: 5 FRAMES");
    expect(edl.some((l) => l.startsWith("003") && l.includes("00:00:15:00 00:00:17:00 01:00:08:00 01:00:10:00"))).toBe(true);
    expect(edl.some((l) => l.includes("-25.0"))).toBe(true);
  });
});
