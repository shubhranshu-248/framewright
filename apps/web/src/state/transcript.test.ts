import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND, type ProjectView, type TrackView } from "@framewright/engine-wasm";
import { captionTracks, isFiller, pauseRanges, transcriptOf, wordRanges, type TranscriptWord } from "./transcript";

const S = FLICKS_PER_SECOND;
const title = (text: string, words?: [number, number][]) => ({ text, size: 54, color: "#ffffff", x: 500, y: 880, backdrop: false, ...(words ? { words } : {}) });
const track = (id: string, clips: object[], kind = "video") => ({ id, name: id, kind, clips }) as unknown as TrackView;

const w = (text: string, start: number, end: number): TranscriptWord => ({ clip: "c", text, start, end, filler: isFiller(text), estimated: false });

describe("isFiller", () => {
  it("knows hesitations, not meaningful words", () => {
    expect(["um", "Uh,", "erm...", "Hmm?"].every(isFiller)).toBe(true);
    expect(["like", "so", "umbrella", "you"].some(isFiller)).toBe(false);
  });
});

describe("transcriptOf", () => {
  it("lays out heard words at their timeline times, retyped captions paced", () => {
    const t = track("cap", [
      { id: "a", start: 2 * S, duration: 2 * S, title: title("um hello\nthere", [[0, 300], [500, 900], [1000, 1600]]) },
      { id: "b", start: 5 * S, duration: 1 * S, title: title("edited text", [[0, 300]]) },
    ]);
    const lines = transcriptOf(t);
    expect(lines[0]!.words.map((x) => [x.text, x.start, x.end, x.filler])).toEqual([
      ["um", 2, 2.3, true],
      ["hello", 2.5, 2.9, false],
      ["there", 3, 3.6, false],
    ]);
    expect(lines[1]!.words.every((x) => x.estimated)).toBe(true);
    expect(lines[1]!.words[0]!.start).toBe(5);
  });
});

describe("captionTracks", () => {
  it("puts auto captions first", () => {
    const view = {
      tracks: [
        track("titles", [{ id: "1", start: 0, duration: S, title: title("A") }, { id: "2", start: S, duration: S, title: title("B") }]),
        track("caps", [{ id: "3", start: 0, duration: S, title: title("hi", [[0, 100]]) }]),
        track("a1", [], "audio"),
      ],
    } as unknown as ProjectView;
    expect(captionTracks(view).map((t) => t.id)).toEqual(["caps", "titles"]);
  });
});

describe("wordRanges", () => {
  const all = [w("so", 0, 0.3), w("um", 0.5, 0.7), w("we", 1.0, 1.2), w("went", 1.25, 1.5), w("home", 3, 3.4)];
  it("cuts a word with a little margin, never into the words kept", () => {
    const [[a, b]] = wordRanges(all, new Set([1])) as [[number, number]];
    expect(a).toBeCloseTo(0.46);
    expect(b).toBeCloseTo(0.82);
  });
  it("takes a run of picked words as one stretch, pauses between included", () => {
    expect(wordRanges(all, new Set([2, 3]))).toEqual([[0.96, 1.62]]);
    expect(wordRanges(all, new Set([3, 2, 4]))[0]![1]).toBeCloseTo(3.52);
  });
  it("stops at the neighbours", () => {
    const tight = [w("a", 0, 1), w("b", 1, 2), w("c", 2, 3)];
    expect(wordRanges(tight, new Set([1]))).toEqual([[1, 2]]);
  });
});

describe("pauseRanges", () => {
  it("shortens long pauses and keeps a breath", () => {
    const all = [w("a", 0, 1), w("b", 1.5, 2), w("c", 4, 5)];
    expect(pauseRanges(all)).toEqual([[2.25, 3.75]]);
  });
});
