import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { levelAt } from "../player/keyframes";
import { bleepRanges, muteEdits, mutedKeys, sameWords, SILENT_MB, toneSamples, wordKey } from "./bleep";
import type { TranscriptWord } from "./transcript";

const w = (text: string, start: number, end: number): TranscriptWord => ({ clip: "t", text, start, end, filler: false, estimated: false });
const clip = (extra: Partial<ClipView> = {}): ClipView =>
  ({ id: "c", media: "m", start: 0, sourceIn: 0, duration: 10 * S, opacity: 1000, blend: "normal", volumeMb: -300, fadeIn: 0, fadeOut: 0, dissolve: 0, ...extra }) as ClipView;

describe("bleep", () => {
  it("compares words without case or punctuation", () => {
    expect(wordKey("Darn!")).toBe("darn");
    const all = [w("darn", 0, 0.3), w("it", 0.3, 0.5), w("Darn,", 2, 2.3)];
    expect([...sameWords(all, new Set([0]))]).toEqual([0, 2]);
  });
  it("pads words and joins touching ones", () => {
    expect(bleepRanges([w("b", 2, 2.4), w("a", 1, 1.2), w("c", 1.25, 1.4)])).toEqual([
      [0.97, 1.43],
      [1.97, 2.4299999999999997],
    ]);
  });
  it("makes a soft-edged tone", () => {
    const s = toneSamples(0.1, 48000);
    expect(s.length).toBe(4800);
    expect(Math.abs(s[0]!)).toBe(0);
    expect(Math.max(...s)).toBeCloseTo(0.35, 2);
  });
  it("dips the speech to silence and back to its own level", () => {
    const keys = mutedKeys(clip(), [[2, 3]])!;
    const at = (t: number) => levelAt(keys, t);
    expect(at(1)).toBe(-300);
    expect(at(2.5)).toBe(SILENT_MB);
    expect(at(4)).toBe(-300);
    expect(mutedKeys(clip(), [[12, 13]])).toBeNull();
  });
  it("follows clip timing and speed", () => {
    // Clip at 5 s, from 1 s into the file, at double speed: timeline 6-7 s is media 3-5 s.
    const keys = mutedKeys(clip({ start: 5 * S, sourceIn: 1 * S, speed: 2000 }), [[6, 7]])!;
    expect(levelAt(keys, 4)).toBe(SILENT_MB);
    expect(levelAt(keys, 2)).toBe(-300);
    expect(levelAt(keys, 6)).toBe(-300);
  });
  it("keeps existing volume keys outside the bleep", () => {
    const keys = mutedKeys(clip({ volumeKeys: [{ at: 0, value: 0 }, { at: 10 * S, value: -1000 }] }), [[5, 6]])!;
    expect(levelAt(keys, 0)).toBe(0);
    expect(levelAt(keys, 5.5)).toBe(SILENT_MB);
    expect(levelAt(keys, 10)).toBe(-1000);
    expect(levelAt(keys, 2)).toBeCloseTo(-200, 0);
  });
  it("only touches clips that make sound, on unlocked tracks", () => {
    const view = {
      name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
      media: [{ id: "m", name: "talk.mp4", hasVideo: true, hasAudio: true }, { id: "p", name: "photo.jpg", hasVideo: true, hasAudio: false }],
      tracks: [
        { id: "v1", kind: "video", name: "V1", clips: [clip(), clip({ id: "photo", media: "p", start: 10 * S })] },
        { id: "v2", kind: "video", name: "V2", clips: [clip({ id: "title", media: "", title: { text: "hi" } as never })] },
        { id: "a1", kind: "audio", name: "A1", clips: [clip({ id: "music", media: "x" })] },
        { id: "a2", kind: "audio", name: "A2", locked: true, clips: [clip({ id: "locked", media: "x" })] },
      ],
    } as unknown as ProjectView;
    expect(muteEdits(view, [[2, 3]]).map((e) => e.clip)).toEqual(["c", "music"]);
  });
});
