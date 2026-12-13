import { describe, expect, it } from "vitest";
import type { ClipView, ProjectView, TrackView } from "@framewright/engine-wasm";
import { flattenView, isSequenceMedia, sequenceOfClip } from "./compound";
import { audioClipsFrom } from "./audio";
import { videoLayersAt } from "./resolve";

const S = 705_600_000;

function clip(id: string, media: string, start: number, duration: number, extra: Partial<ClipView> = {}): ClipView {
  return { id, media, start: start * S, sourceIn: 0, duration: duration * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, ...extra };
}

function track(id: string, kind: "video" | "audio", clips: ClipView[], extra: Partial<TrackView> = {}): TrackView {
  return { id, kind, name: id, clips, ...extra };
}

/** Main: V1 has the compound at 10-15 showing sequence 2-7; V2 above. Inside: a 0-4, b 4-8 on SV, music 0-8 on SA. */
function project(extra: Partial<ClipView> = {}): ProjectView {
  return {
    name: "p",
    fpsNum: 30,
    fpsDen: 1,
    width: 1920,
    height: 1080,
    sampleRate: 48000,
    media: [
      { id: "cam", name: "cam.mp4", fingerprint: "v1:cam", duration: 60 * S, hasVideo: true, hasAudio: true, still: false },
      { id: "song", name: "song.wav", fingerprint: "v1:song", duration: 60 * S, hasVideo: false, hasAudio: true, still: false },
      { id: "mseq", name: "Intro", fingerprint: "seq:s1", duration: 8 * S, hasVideo: true, hasAudio: true, still: false },
    ],
    tracks: [track("V1", "video", [clip("x", "cam", 0, 5), clip("comp", "mseq", 10, 5, { sourceIn: 2 * S, ...extra })]), track("V2", "video", [clip("logo", "cam", 11, 1)])],
    sequences: [
      {
        id: "s1",
        name: "Intro",
        media: "mseq",
        tracks: [
          track("SV", "video", [clip("a", "cam", 0, 4, { fadeIn: S }), clip("b", "cam", 4, 4, { sourceIn: 20 * S, speed: 2000 })]),
          track("SA", "audio", [clip("music", "song", 0, 8)]),
        ],
      },
    ],
  } as ProjectView;
}

describe("flattenView", () => {
  it("lays the sequence in above the compound's track, cut to what it shows", () => {
    const v = project();
    const f = flattenView(v);
    expect(f.tracks.map((t) => t.id)).toEqual(["V1", "SV~comp", "SA~comp", "V2"]);
    expect(f.tracks[0]!.clips.map((c) => c.id)).toEqual(["x"]);
    const [a, b] = f.tracks[1]!.clips;
    // a: inner 0-4 -> timeline 8-12, cut to 10-12, 2 s into its media, fade gone.
    expect([a!.start / S, a!.duration / S, a!.sourceIn / S, a!.fadeIn]).toEqual([10, 2, 2, 0]);
    // b: inner 4-8 -> 12-16, cut to 12-15; no head cut, so source unchanged.
    expect([b!.start / S, b!.duration / S, b!.sourceIn / S]).toEqual([12, 3, 20]);
    expect(f.tracks[2]!.clips[0]!.sourceIn / S).toBe(2);
    expect(flattenView(v)).toBe(f);
  });

  it("leaves a project without compounds alone", () => {
    const v = { ...project(), sequences: undefined };
    expect(flattenView(v)).toBe(v);
  });

  it("carries opacity, volume and silence from the compound clip", () => {
    const f = flattenView(project({ opacity: 500, volumeMb: -600, silent: true }));
    expect(f.tracks[1]!.clips[0]!.opacity).toBe(500);
    expect(f.tracks[1]!.volumeMb).toBe(-600);
    expect(f.tracks[2]!.muted).toBe(true);
  });

  it("gives a second copy of a compound its own clip ids", () => {
    const v = project();
    v.tracks[1]!.clips.push(clip("comp2", "mseq", 20, 2));
    const f = flattenView(v);
    const ids = f.tracks.flatMap((t) => t.clips.map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("a~comp2");
  });

  it("feeds the player and export the clips inside", () => {
    const v = project();
    expect(videoLayersAt(v, 10.5).map((h) => h.clipId)).toEqual(["a"]);
    expect(videoLayersAt(v, 11.5).map((h) => h.clipId)).toEqual(["a", "logo"]);
    expect(audioClipsFrom(v, 0).some((c) => c.startSecs === 10 && c.durationSecs === 5)).toBe(true);
  });

  it("knows sequence media and the sequence of a compound clip", () => {
    const v = project();
    expect(isSequenceMedia(v.media[2])).toBe(true);
    expect(isSequenceMedia(v.media[0])).toBe(false);
    expect(sequenceOfClip(v, v.tracks[0]!.clips[1]!)?.id).toBe("s1");
  });
});
