import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND } from "@framewright/engine-wasm";
import { balanceLines, captionsToCues, dropLoops, placeWords, planWindows, wordsToCaptions } from "./captions";

const R = 16000;

/** Speech-like tone in the given [from, to] second stretches, silence elsewhere. */
function speech(secs: number, talk: [number, number][]): Float32Array {
  const a = new Float32Array(secs * R);
  for (const [f, t] of talk) for (let i = f * R; i < t * R; i++) a[i] = 0.3 * Math.sin((i / R) * 2 * Math.PI * 220);
  return a;
}

const w = (text: string, start: number, end: number) => ({ text, start, end });

describe("planWindows", () => {
  it("keeps short sound in one window", () => {
    expect(planWindows(speech(10, [[1, 9]]), R)).toEqual([[0, 10 * R]]);
  });

  it("cuts long speech at a quiet moment before 28 s", () => {
    // Talk 0-20 s, breath 20-21 s, talk 21-60 s.
    const win = planWindows(speech(60, [[0, 20], [21, 40], [40.5, 60]]), R);
    expect(win.length).toBeGreaterThan(1);
    for (const [a, b] of win) expect((b - a) / R).toBeLessThanOrEqual(28 + 1e-9);
    // The first cut lands in the breath, not mid-word.
    expect(win[0]![1] / R).toBeGreaterThanOrEqual(20);
    expect(win[0]![1] / R).toBeLessThanOrEqual(21);
    // Windows follow on with nothing lost.
    for (let i = 1; i < win.length; i++) expect(win[i]![0]).toBe(win[i - 1]![1]);
    expect(win[win.length - 1]![1]).toBe(60 * R);
  });

  it("skips windows with no speech", () => {
    const win = planWindows(speech(90, [[1, 5], [70, 75]]), R);
    expect(win.every(([a, b]) => b > a)).toBe(true);
    const covered = (t: number) => win.some(([a, b]) => t * R >= a && t * R < b);
    expect(covered(3)).toBe(true);
    expect(covered(72)).toBe(true);
    expect(covered(45)).toBe(false);
  });

  it("finds nothing in silence", () => {
    expect(planWindows(new Float32Array(5 * R), R)).toEqual([]);
  });
});

describe("wordsToCaptions", () => {
  it("breaks at pauses and sentence ends, and holds a moment after the last word", () => {
    const caps = wordsToCaptions([
      w("Hello", 0, 0.4),
      w("everyone,", 0.45, 0.9),
      w("welcome", 1, 1.4),
      w("back.", 1.45, 1.8),
      w("Today", 3, 3.3),
      w("we", 3.35, 3.5),
      w("cook.", 3.55, 4),
    ]);
    expect(caps.map((c) => c.text)).toEqual(["Hello everyone, welcome back.", "Today we cook."]);
    expect(caps[0]!.start).toBe(0);
    expect(caps[0]!.end).toBeCloseTo(2.05);
    expect(caps[1]!.end).toBeCloseTo(4.25);
    expect(caps[1]!.words).toEqual([[0, 300], [350, 500], [550, 1000]]);
  });

  it("never runs into the next caption", () => {
    const caps = wordsToCaptions([w("One.", 0, 0.2), w("Two", 0.95, 1.1)], "short");
    expect(caps[0]!.end).toBeLessThanOrEqual(caps[1]!.start);
    expect(caps[0]!.end - caps[0]!.start).toBeCloseTo(0.7);
  });

  it("keeps social captions to a few words on one line", () => {
    const words = "this is the best thing that ever happened to me".split(" ").map((t, i) => w(t, i * 0.3, i * 0.3 + 0.25));
    const caps = wordsToCaptions(words, "short");
    for (const c of caps) {
      expect(c.text.includes("\n")).toBe(false);
      expect(c.text.split(" ").length).toBeLessThanOrEqual(4);
      expect(c.text.length).toBeLessThanOrEqual(22);
    }
    expect(caps.map((c) => c.text).join(" ")).toBe("this is the best thing that ever happened to me");
  });

  it("splits long subtitles over two balanced lines", () => {
    const words = "we drove all night through the mountains and arrived just as the sun came up".split(" ").map((t, i) => w(t, i * 0.25, i * 0.25 + 0.2));
    const caps = wordsToCaptions(words, "standard");
    for (const c of caps) for (const line of c.text.split("\n")) expect(line.length).toBeLessThanOrEqual(42);
    expect(caps[0]!.text.split("\n").length).toBe(2);
  });

  it("drops Whisper's word loops", () => {
    expect(dropLoops([w("you", 0, 1), w("you", 1, 2), w("You.", 2, 3), w("you", 3, 4), w("ok", 4, 5)]).map((x) => x.text)).toEqual(["you", "you", "ok"]);
  });
});

describe("balanceLines", () => {
  it("leaves short text on one line", () => {
    expect(balanceLines(["short", "line"], 42, 2)).toBe("short line");
  });
  it("splits where both lines come out about the same", () => {
    expect(balanceLines("aaaa bbbb cccc dddd".split(" "), 10, 2)).toBe("aaaa bbbb\ncccc dddd");
  });
});

describe("placeWords", () => {
  it("moves words onto the timeline through each clip's start and speed", () => {
    const places = [
      { from: 0, to: 10, at: 5, speed: 1 },
      { from: 10, to: 20, at: 30, speed: 2 },
    ];
    const out = placeWords([w("a", 1, 2), w("b", 12, 14), w("lost", 25, 26)], places);
    expect(out).toEqual([w("a", 6, 7), w("b", 31, 32)]);
  });
});

describe("captionsToCues", () => {
  it("turns seconds into flicks", () => {
    expect(captionsToCues([{ start: 1, end: 2.5, text: "hi" }])).toEqual([{ start: FLICKS_PER_SECOND, duration: 1.5 * FLICKS_PER_SECOND, text: "hi" }]);
    expect(captionsToCues([{ start: 1, end: 2.5, text: "hi", words: [[0, 300]] }])[0]!.words).toEqual([[0, 300]]);
  });
});
