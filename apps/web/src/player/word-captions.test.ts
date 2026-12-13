import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { animateTitle, spokenTimes, wordAt, wordTimes, wordsOf } from "./title-anim";

const style: TitleStyle = { text: "so we went\nall the way", size: 60, color: "#ffffff", x: 500, y: 850, backdrop: false, animation: "karaoke" };

describe("word-by-word captions", () => {
  it("splits words across lines", () => {
    expect(wordsOf(style.text)).toEqual(["so", "we", "went", "all", "the", "way"]);
  });

  it("paces words by length and finishes before the caption ends", () => {
    const t = wordTimes(["a", "longer", "b"], 3);
    expect(t[0]).toBe(0);
    expect(t[2]! - t[1]!).toBeGreaterThan(t[1]! - t[0]!);
    expect(t[2]!).toBeLessThan(3 - 0.3 + 1e-9);
    expect(wordAt(t, -0.1)).toBe(-1);
    expect(wordAt(t, 0)).toBe(0);
    expect(wordAt(t, 2.9)).toBe(2);
  });

  it("lights up the spoken word, or shows words as they are said", () => {
    const len = 3;
    const a = animateTitle(style, undefined, 0.01, len - 0.01, len);
    expect(a.style.activeWord).toBe(0);
    expect(a.opacity).toBe(1); // captions come on at once
    expect(animateTitle(style, undefined, len - 0.01, 0.01, len).opacity).toBeLessThan(0.2); // and fade off at the end
    const mid = animateTitle(style, undefined, 1.5, 1.5, len);
    expect(mid.style.activeWord).toBeGreaterThan(1);
    expect(mid.opacity).toBe(1);
    const words = animateTitle({ ...style, animation: "words" }, undefined, 1.5, 1.5, len);
    expect(words.style.wordsShown).toBe(mid.style.activeWord! + 1);
    expect(words.style.text).toBe(style.text);
  });
});

describe("captions with real word times", () => {
  it("lights each word when it is actually said", () => {
    const timed: TitleStyle = { ...style, text: "so we went", words: [[0, 200], [1500, 1700], [1800, 2600]] };
    expect(spokenTimes(timed, 3)).toEqual([0, 1.5, 1.8]);
    expect(animateTitle(timed, undefined, 1.0, 2, 3).style.activeWord).toBe(0);
    expect(animateTitle(timed, undefined, 1.6, 1.4, 3).style.activeWord).toBe(1);
  });
  it("falls back to pacing once the text is retyped", () => {
    const edited: TitleStyle = { ...style, text: "so we went home", words: [[0, 200], [1500, 1700], [1800, 2600]] };
    expect(spokenTimes(edited, 3)).toEqual(wordTimes(wordsOf(edited.text), 3));
  });
});
