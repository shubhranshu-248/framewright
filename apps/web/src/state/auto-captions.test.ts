import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { captionStyle, soundClips } from "./auto-captions";
import { SUBTITLE_STYLE } from "./subtitles";

describe("captionStyle", () => {
  it("keeps plain subtitles as imported ones look", () => {
    expect(captionStyle("subtitle", "standard")).toEqual(SUBTITLE_STYLE);
  });
  it("makes social captions big, bold and animated", () => {
    const s = captionStyle("karaoke", "short");
    expect(s.animation).toBe("karaoke");
    expect(s.size).toBeGreaterThan(SUBTITLE_STYLE.size);
    expect(s.weight).toBe(800);
  });
});

describe("soundClips", () => {
  const clip = (id: string, start: number, extra: object = {}) => ({ id, media: "m1", start, duration: 10, sourceIn: 0, ...extra });
  const view = {
    media: [
      { id: "m1", fingerprint: "fp1", duration: 100, hasAudio: true },
      { id: "m2", fingerprint: "fp2", duration: 100, hasAudio: false },
    ],
    tracks: [
      { id: "v1", kind: "video", clips: [clip("b", 20), clip("a", 0), clip("rev", 40, { reversed: true }), clip("pic", 60, { media: "m2" })] },
      { id: "a1", kind: "audio", muted: true, clips: [clip("mute", 0)] },
    ],
  } as unknown as ProjectView;

  it("takes the picked clips with sound, in timeline order", () => {
    expect(soundClips(view, ["b", "a", "rev", "pic", "mute"]).map((c) => c.clip.id)).toEqual(["a", "b"]);
  });
});

describe("friendly", () => {
  it("turns download and memory failures into plain advice", async () => {
    const { friendly } = await import("./auto-captions");
    expect(friendly(new TypeError("Failed to fetch"))).toMatch(/download/);
    expect(friendly(new Error("WebGPU out of memory"))).toMatch(/memory/);
    expect(friendly(new Error("odd"))).toBe("Could not make captions: odd");
  });
});
