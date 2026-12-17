import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { clipMenuState } from "./clip-menu";

const S = 705_600_000;
const clip = (id: string, media: string, start: number, len: number, extra = {}) => ({ id, media, start: start * S, sourceIn: 0, duration: len * S, opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, ...extra });
const view = {
  media: [
    { id: "cam", name: "cam.mp4", fingerprint: "v1:a", duration: 50 * S, hasVideo: true, hasAudio: true, still: false },
    { id: "logo", name: "logo.png", fingerprint: "v1:b", duration: 5 * S, hasVideo: true, hasAudio: false, still: true },
    { id: "nest", name: "Compound 1", fingerprint: "seq:s1", duration: 4 * S, hasVideo: true, hasAudio: true, still: false },
  ],
  sequences: [{ id: "s1", name: "Compound 1", media: "nest", tracks: [] }],
  tracks: [
    { id: "V1", kind: "video", name: "V1", clips: [clip("a", "cam", 0, 10), clip("b", "cam", 10, 5), clip("n", "nest", 20, 4)] },
    { id: "V2", kind: "video", name: "V2", locked: true, clips: [clip("l", "logo", 0, 5)] },
  ],
} as unknown as ProjectView;

describe("clipMenuState", () => {
  it("acts on the clip alone when it is not selected", () => {
    const s = clipMenuState(view, "a", ["b"], 3)!;
    expect(s).toMatchObject({ count: 1, canSplit: true, canDetach: true, compound: false, canCompound: true });
  });
  it("acts on the whole selection when the clip is in it", () => {
    const s = clipMenuState(view, "a", ["a", "b"], 12)!;
    expect(s.count).toBe(2);
    expect(s.canSplit).toBe(true);
  });
  it("cannot split where the playhead is not inside, or on a locked track", () => {
    expect(clipMenuState(view, "a", [], 10)!.canSplit).toBe(false);
    expect(clipMenuState(view, "l", [], 2)).toMatchObject({ canSplit: false, canCompound: false, canDetach: false });
  });
  it("offers open and break apart on a compound clip", () => {
    expect(clipMenuState(view, "n", ["n"], 0)!.compound).toBe(true);
    expect(clipMenuState(view, "nope", [], 0)).toBeNull();
  });
  it("offers speed and direction on one video clip only", () => {
    expect(clipMenuState(view, "a", [], 0)).toMatchObject({ canRetime: true, speed: 1000, reversed: false });
    expect(clipMenuState(view, "a", ["a", "b"], 0)!.canRetime).toBe(false);
    // With only its linked sound selected too, the clip still counts as one.
    const linked = { ...view, tracks: [{ ...view.tracks[0]!, clips: [{ ...view.tracks[0]!.clips[0]!, link: "L" }] }, { id: "A1", kind: "audio", name: "A1", clips: [clip("s", "cam", 0, 10, { link: "L" })] }] } as unknown as ProjectView;
    expect(clipMenuState(linked, "a", ["a", "s"], 0)).toMatchObject({ count: 2, canRetime: true });
    expect(clipMenuState(view, "l", [], 0)!.canRetime).toBe(false);
    expect(clipMenuState(view, "n", [], 0)!.canRetime).toBe(false);
  });
});
