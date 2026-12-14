import { describe, expect, it } from "vitest";
import { piecesOf, sentencesOf, tokensOf } from "./tts-text";

describe("voice-over text", () => {
  it("splits sentences and lines", () => {
    expect(sentencesOf("Hi there! How are you?\n\nFine. Thanks…")).toEqual(["Hi there!", "How are you?", "Fine.", "Thanks…"]);
    expect(sentencesOf('He said "stop." Then left')).toEqual(['He said "stop."', "Then left"]);
    expect(sentencesOf("  \n ")).toEqual([]);
  });

  it("maps phonemes to ids and skips unknown ones", () => {
    expect(tokensOf("ab?c", { a: 1, b: 2, c: 3 })).toEqual([1, 2, 3]);
  });

  it("cuts long phoneme strings at spaces within the limit", () => {
    const vocab = { a: 1, " ": 2 };
    const p = piecesOf("aaa aaa aaa aaa", vocab, 8);
    expect(p).toEqual(["aaa aaa", "aaa aaa"]);
    for (const x of p) expect(tokensOf(x, vocab).length).toBeLessThanOrEqual(8);
    expect(piecesOf("aaaaaaaaaaaa", vocab, 5)).toEqual(["aaaaa", "aaaaa", "aa"]);
  });
});
