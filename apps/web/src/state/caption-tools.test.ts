import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { casePlan, fastCaptions, readingSpeed, shiftPlan, withCase } from "./caption-tools";

const base = { opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, media: "", sourceIn: 0 };
const view = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, media: [],
  tracks: [
    { id: "cap", kind: "video", name: "Captions", clips: [
      { id: "b", start: 3 * S, duration: 1 * S, ...base, title: { text: "this is far too much text to read in one second" } },
      { id: "a", start: S / 2, duration: 2 * S, ...base, title: { text: "hello there. i'm Sam" } },
    ] },
    { id: "v1", kind: "video", name: "V1", clips: [{ id: "m", start: 0, duration: 9 * S, ...base, media: "m1" }] },
  ],
} as unknown as ProjectView;

describe("caption tools", () => {
  it("shifts every caption, never before the start", () => {
    const later = shiftPlan(view, "cap", 0.25);
    expect(later.applied).toBe(0.25);
    expect(later.items.map((i) => [i.clip, i.start])).toEqual([["b", 3.25 * S], ["a", 0.75 * S]]);
    const early = shiftPlan(view, "cap", -2);
    expect(early.applied).toBe(-0.5);
    expect(early.items.find((i) => i.clip === "a")!.start).toBe(0);
    expect(shiftPlan(view, "v1", 1).items).toEqual([]);
  });

  it("changes case", () => {
    expect(withCase("hello there. i'm Sam", "upper")).toBe("HELLO THERE. I'M SAM");
    expect(withCase("HELLO THERE. I'M SAM", "lower")).toBe("hello there. i'm sam");
    expect(withCase("HELLO THERE! i think i'm OK? yes", "sentence")).toBe("Hello there! I think I'm ok? Yes");
    expect(casePlan(view, "cap", "upper").map(([id, t]) => [id, t.text])).toEqual([
      ["b", "THIS IS FAR TOO MUCH TEXT TO READ IN ONE SECOND"],
      ["a", "HELLO THERE. I'M SAM"],
    ]);
  });

  it("finds captions too fast to read", () => {
    expect(readingSpeed({ duration: 2 * S, title: { text: "ab cd" } } as never)).toBe(2);
    expect(fastCaptions(view, "cap").map((c) => c.id)).toEqual(["b"]);
  });
});
