import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { audioSignature } from "./audio";

const base = (): ProjectView =>
  ({
    name: "", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
    media: [{ id: "v", name: "v", fingerprint: "a", duration: 9 * S, hasVideo: true, hasAudio: true }],
    tracks: [
      { id: "t1", kind: "video", name: "V1", clips: [{ id: "1", media: "v", start: 0, sourceIn: 0, duration: 4 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 }] },
    ],
  }) as ProjectView;

describe("audioSignature", () => {
  it("changes when an edit changes what is heard", () => {
    const a = base();
    const b = base();
    b.tracks[0]!.clips[0]!.volumeMb = -600;
    expect(audioSignature(a)).not.toBe(audioSignature(b));
    const c = base();
    c.tracks[0]!.clips[0]!.silent = true;
    expect(audioSignature(a)).not.toBe(audioSignature(c));
    const d = base();
    d.tracks[0]!.clips = [];
    expect(audioSignature(a)).not.toBe(audioSignature(d));
  });
  it("ignores picture-only edits and the live mixer", () => {
    const a = base();
    const b = base();
    b.tracks[0]!.clips[0]!.opacity = 500;
    expect(audioSignature(a)).toBe(audioSignature(b));
    const c = base();
    (c.tracks[0] as { volumeMb?: number }).volumeMb = -1200;
    (c.tracks[0] as { pan?: number }).pan = 50;
    expect(audioSignature(a)).toBe(audioSignature(c));
  });
});
