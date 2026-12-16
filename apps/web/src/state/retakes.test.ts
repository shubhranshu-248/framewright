import { describe, expect, it } from "vitest";
import { findRetakes, isRetake, norm, phrases } from "./retakes";
import type { TranscriptWord } from "./transcript";

/** Words from "text|pause" pieces: each word lasts 0.3 s, "|" is a 1 s pause. */
function words(script: string): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  let t = 0;
  for (const tok of script.split(/\s+/)) {
    if (tok === "|") {
      t += 1;
      continue;
    }
    out.push({ clip: "c", text: tok, start: t, end: t + 0.3, filler: /^(um|uh)[,.]?$/i.test(tok), estimated: false });
    t += 0.35;
  }
  return out;
}

const text = (all: TranscriptWord[], picked: Set<number>) => [...picked].sort((a, b) => a - b).map((i) => all[i]!.text).join(" ");

describe("retakes", () => {
  it("splits phrases at pauses and sentence ends", () => {
    const all = words("Hello there. How are | you today");
    expect(phrases(all)).toEqual([[0, 1], [2, 3], [4, 5]]);
    expect(norm("We're,")).toBe("we're");
  });

  it("knows a false start and a line said again", () => {
    expect(isRetake(["so", "today", "we"], ["so", "today", "we're", "going", "to", "cook"])).toBe(true);
    expect(isRetake(["the", "best", "way", "to", "do", "it"], ["the", "easiest", "way", "to", "do", "it"])).toBe(true);
    expect(isRetake(["thanks", "for", "watching"], ["see", "you", "next", "time"])).toBe(false);
    expect(isRetake(["so"], ["so", "today"])).toBe(false);
    expect(isRetake(["i", "love", "it"], ["i", "love", "it", "so", "much"], true)).toBe(false);
  });

  it("cuts the earlier takes and keeps the last one", () => {
    const all = words("So today we | um so today we | So today we're going to cook pasta. | First boil the water.");
    expect(text(all, findRetakes(all))).toBe("So today we um so today we");
  });

  it("leaves different lines and far-apart repeats alone", () => {
    const fine = words("Welcome back everyone. | Today is about bread. | Let's get started. I love the dough. I love the crust too.");
    expect(findRetakes(fine).size).toBe(0);
    const far = words(`Add the salt now. ${"| ".repeat(12)} Add the salt now please.`);
    expect(findRetakes(far).size).toBe(0);
  });
});
