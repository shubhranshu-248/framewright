import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { audioClipsFrom, automateClipGain, dbToGain, slotFor, type AudioClip } from "./audio";
import { fadeLevel } from "./resolve";

const clip = { mediaId: "m", startSecs: 10, sourceInSecs: 2, durationSecs: 5, gain: 1, fadeInSecs: 0, fadeOutSecs: 0, trackId: "t", trackGain: 1, speed: 1 };

describe("volume and fades", () => {
  it("converts decibels and treats -60 dB as silence", () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3);
    expect(dbToGain(-60)).toBe(0);
  });
  it("ramps in and out linearly", () => {
    expect(fadeLevel(10, 5, 1, 2, 10)).toBe(0);
    expect(fadeLevel(10, 5, 1, 2, 10.5)).toBeCloseTo(0.5);
    expect(fadeLevel(10, 5, 1, 2, 12)).toBe(1);
    expect(fadeLevel(10, 5, 1, 2, 14)).toBeCloseTo(0.5);
    expect(fadeLevel(10, 5, 0, 0, 10)).toBe(1);
  });
  it("writes gain automation from the playhead on", () => {
    const calls: string[] = [];
    const param = {
      setValueAtTime: (v: number, t: number) => calls.push(`set ${v.toFixed(2)}@${t}`),
      linearRampToValueAtTime: (v: number, t: number) => calls.push(`ramp ${v.toFixed(2)}@${t}`),
    } as unknown as AudioParam;
    const c = { ...clip, gain: 0.5, fadeInSecs: 1, fadeOutSecs: 2 };
    // Playback from timeline 10.5 s mapped to context 100 s.
    automateClipGain(param, c, (t) => 100 + (t - 10.5), 10.5);
    expect(calls).toEqual(["set 0.25@100", "ramp 0.50@100.5", "set 0.50@102.5", "ramp 0.00@104.5"]);
  });
});

describe("audio scheduling", () => {
  it("places a block at its timeline time relative to the start", () => {
    // Playback starts at timeline 10 s = context 100 s; source 2 s is timeline 10 s.
    expect(slotFor(clip, 2, 1, 10, 100, 99)).toEqual({ when: 100, offset: 0, duration: 1 });
    expect(slotFor(clip, 3, 1, 10, 100, 99)).toEqual({ when: 101, offset: 0, duration: 1 });
  });
  it("trims blocks to the clip's in and out points", () => {
    const s = slotFor(clip, 1.5, 1, 10, 100, 99)!;
    expect(s.when).toBeCloseTo(100);
    expect(s.offset).toBeCloseTo(0.5);
    expect(s.duration).toBeCloseTo(0.5);
    expect(slotFor(clip, 6.5, 1, 10, 100, 99)!.duration).toBeCloseTo(0.5);
    expect(slotFor(clip, 7, 1, 10, 100, 99)).toBeNull();
  });
  it("skips the part of a block that is already in the past", () => {
    const s = slotFor(clip, 2, 1, 10, 100, 100.25)!;
    expect(s.when).toBeCloseTo(100.25);
    expect(s.offset).toBeCloseTo(0.25);
    expect(s.duration).toBeCloseTo(0.75);
  });
  it("collects clips with sound from video and audio tracks", () => {
    const view: ProjectView = {
      name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
      media: [
        { id: "v", name: "v", fingerprint: "a", duration: 9 * S, hasVideo: true, hasAudio: true },
        { id: "s", name: "s", fingerprint: "b", duration: 9 * S, hasVideo: true, hasAudio: false },
        { id: "a", name: "a", fingerprint: "c", duration: 9 * S, hasVideo: false, hasAudio: true },
      ],
      tracks: [
        { id: "t1", kind: "video", name: "V1", clips: [
          { id: "1", media: "v", start: 0, sourceIn: 0, duration: 4 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 },
          { id: "2", media: "s", start: 4 * S, sourceIn: 0, duration: 4 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 },
        ] },
        { id: "t2", kind: "audio", name: "A1", clips: [{ id: "3", media: "a", start: S, sourceIn: S, duration: 2 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 }] },
      ],
    };
    expect(audioClipsFrom(view, 0).map((c) => c.mediaId)).toEqual(["v", "a"]);
    expect(audioClipsFrom(view, 3.5).map((c) => c.mediaId)).toEqual(["v"]);
  });
});

describe("track switches", () => {
  it("mute silences a track and solo leaves only soloed tracks heard", async () => {
    const { trackHeard } = await import("./audio");
    expect(trackHeard({}, false)).toBe(true);
    expect(trackHeard({ muted: true }, false)).toBe(false);
    expect(trackHeard({}, true)).toBe(false);
    expect(trackHeard({ solo: true }, true)).toBe(true);
    expect(trackHeard({ solo: true, muted: true }, true)).toBe(false);
  });
});

describe("track faders and meters", () => {
  it("carries each track's fader with its clips", async () => {
    const { audioClipsFrom: from } = await import("./audio");
    const view = {
      name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
      media: [{ id: "a", name: "a", fingerprint: "a", duration: 10 * S, hasVideo: false, hasAudio: true }],
      tracks: [{ id: "a1", kind: "audio" as const, name: "A1", volumeMb: -600, clips: [{ id: "1", media: "a", start: 0, sourceIn: 0, duration: 2 * S, opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 }] }],
    };
    const [c] = from(view, 0);
    expect(c).toMatchObject({ trackId: "a1" });
    expect(c!.trackGain).toBeCloseTo(0.501, 3);
  });
  it("measures peaks in dBFS", async () => {
    const { peakDb } = await import("./audio");
    expect(peakDb(new Float32Array([0, 0.5, -1]))).toBeCloseTo(0);
    expect(peakDb(new Float32Array([0.1, -0.05]))).toBeCloseTo(-20);
    expect(peakDb(new Float32Array(4))).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe("audio under a dissolve", () => {
  const base = { opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0 };
  const viewWith = (mediaSecs: number, dissolve: number): ProjectView => ({
    name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
    media: [
      { id: "x", name: "x", fingerprint: "x", duration: mediaSecs * S, hasVideo: true, hasAudio: true },
      { id: "y", name: "y", fingerprint: "y", duration: 9 * S, hasVideo: true, hasAudio: true },
    ],
    tracks: [
      { id: "t1", kind: "video", name: "V1", clips: [
        { id: "2", media: "y", start: 4 * S, sourceIn: 0, duration: 4 * S, ...base, dissolve: dissolve * S },
        { id: "1", media: "x", start: 0, sourceIn: 0, duration: 4 * S, ...base, dissolve: 0 },
      ] },
    ],
  } as ProjectView);

  it("crossfades: the outgoing clip runs on and fades out while the next fades in", () => {
    const [a, b] = audioClipsFrom(viewWith(9, 1), 0) as [AudioClip, AudioClip];
    expect(a.mediaId).toBe("x");
    expect(a.durationSecs).toBeCloseTo(5);
    expect(a.fadeOutSecs).toBeCloseTo(1);
    expect(b.fadeInSecs).toBeCloseTo(1);
    // Halfway through the dissolve both sit at half level.
    expect(fadeLevel(a.startSecs, a.durationSecs, a.fadeInSecs, a.fadeOutSecs, 4.5)).toBeCloseTo(0.5);
    expect(fadeLevel(b.startSecs, b.durationSecs, b.fadeInSecs, b.fadeOutSecs, 4.5)).toBeCloseTo(0.5);
  });

  it("fades out before the cut when the outgoing media has nothing left", () => {
    const [a] = audioClipsFrom(viewWith(4, 1), 0) as [AudioClip];
    expect(a.durationSecs).toBeCloseTo(4);
    expect(a.fadeOutSecs).toBeCloseTo(1);
  });

  it("leaves a plain cut alone", () => {
    const [a, b] = audioClipsFrom(viewWith(9, 0), 0) as [AudioClip, AudioClip];
    expect(a.durationSecs).toBeCloseTo(4);
    expect(a.fadeOutSecs).toBe(0);
    expect(b.fadeInSecs).toBe(0);
  });
});

describe("clip speed", () => {
  it("schedules a double-speed clip's media in half the time", () => {
    const fast = { ...clip, speed: 2 };
    // Media 4..6 s is 1..2 s into the clip's source range (in at 2 s): timeline 11..12.
    const slot = slotFor(fast, 4, 2, 10, 100, 0);
    expect(slot).toEqual({ when: 101, offset: 0, duration: 2 });
    // The clip plays 10 s of media in its 5 s: a block past that is not heard.
    expect(slotFor(fast, 12, 1, 10, 100, 0)).toBeNull();
    // Starting late skips media at double rate.
    const late = slotFor(fast, 2, 4, 10, 100, 100.5)!;
    expect(late.when).toBe(100.5);
    expect(late.offset).toBeCloseTo(1);
  });
});

describe("detached sound", () => {
  it("skips video clips whose sound was detached", () => {
    const base = { opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, start: 0, sourceIn: 0, duration: 4 * S, media: "m" };
    const view = {
      name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, markers: [],
      media: [{ id: "m", name: "m", fingerprint: "f", duration: 60 * S, hasVideo: true, hasAudio: true }],
      tracks: [
        { id: "v", kind: "video", name: "V1", clips: [{ ...base, id: "pic", silent: true }] },
        { id: "a", kind: "audio", name: "A1", clips: [{ ...base, id: "snd" }] },
      ],
    } as unknown as ProjectView;
    expect(audioClipsFrom(view, 0)).toHaveLength(1);
  });
});
