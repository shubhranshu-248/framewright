import { beforeEach, describe, expect, it } from "vitest";
import { AudioEngine, SCRUB_SECS, scrubSpans, type AudioClip } from "./audio";
import { scrubOn, useScrub } from "../state/scrub";

const clip: AudioClip = { mediaId: "m", startSecs: 10, sourceInSecs: 2, durationSecs: 5, gain: 1, fadeInSecs: 0, fadeOutSecs: 0, trackId: "t", trackGain: 1, speed: 1 };

describe("audio scrubbing", () => {
  beforeEach(() => localStorage.clear());

  it("plays a short span of each clip under the playhead", () => {
    expect(scrubSpans([clip], 11)).toEqual([{ clip, from: 3, to: 3 + SCRUB_SECS }]);
    expect(scrubSpans([clip], 9.9)).toEqual([]);
    expect(scrubSpans([clip], 15)).toEqual([]);
  });

  it("stops at the clip's out point and follows its speed", () => {
    const [end] = scrubSpans([clip], 14.97);
    expect(end!.to).toBeCloseTo(7);
    const fast = { ...clip, speed: 2 };
    const [s] = scrubSpans([fast], 11);
    expect(s!.from).toBeCloseTo(4);
    expect(s!.to - s!.from).toBeCloseTo(SCRUB_SECS * 2);
  });

  it("mixes every track heard at that time", () => {
    const music = { ...clip, mediaId: "song", trackId: "a1", startSecs: 0, sourceInSecs: 0, durationSecs: 60 };
    expect(scrubSpans([clip, music], 12).map((s) => s.clip.mediaId)).toEqual(["m", "song"]);
  });

  it("does nothing where no sound is under the playhead", async () => {
    let asked = 0;
    const engine = new AudioEngine();
    await engine.scrub([clip], 3, async () => {
      asked++;
      return null;
    });
    expect(asked).toBe(0);
  });

  it("is on until turned off, and remembers", () => {
    useScrub.setState({ on: true });
    expect(scrubOn()).toBe(true);
    expect(useScrub.getState().toggle()).toBe(false);
    expect(localStorage.getItem("fw.audioScrub")).toBe("off");
    expect(useScrub.getState().toggle()).toBe(true);
    expect(scrubOn()).toBe(true);
  });
});
