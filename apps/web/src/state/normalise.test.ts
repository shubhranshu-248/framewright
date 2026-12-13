import { describe, expect, it } from "vitest";
import { normaliseMb, soundClipsOf } from "./normalise";
import type { ProjectView } from "@framewright/engine-wasm";

describe("normalise loudness", () => {
  it("moves the clip to the target, held back by the peak ceiling", () => {
    expect(normaliseMb(-24, -12, -16)).toBe(800);
    expect(normaliseMb(-10, -0.5, -16)).toBe(-600);
    // +8 dB wanted, but the peak is at -4 dBFS: only +3 dB fits under -1.
    expect(normaliseMb(-24, -4, -16)).toBe(300);
    expect(normaliseMb(-80, -60, -14)).toBe(1200);
    expect(normaliseMb(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, -16)).toBeNull();
  });
  it("only picks selected clips with sound", () => {
    const view = {
      media: [{ id: "a", fingerprint: "v1:a", hasAudio: true }, { id: "v", fingerprint: "v1:v", hasAudio: false }],
      tracks: [{ clips: [{ id: "1", media: "a" }, { id: "2", media: "v" }, { id: "3", media: "a", silent: true }, { id: "4", media: "a" }] }],
    } as unknown as ProjectView;
    expect(soundClipsOf(view, ["1", "2", "3"]).map((c) => c.id)).toEqual(["1"]);
  });
});
