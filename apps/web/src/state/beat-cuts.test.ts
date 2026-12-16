import { describe, expect, it } from "vitest";
import { beatCutPlan, type BeatCutClip } from "./beat-cuts";

const B = 100; // a beat every 100 flicks, from 50
const beats = Array.from({ length: 12 }, (_, k) => 50 + k * B);
const clip = (id: string, start: number, duration: number, max = Infinity): BeatCutClip => ({ id, start, duration, max });

describe("cut to the beat", () => {
  it("lines clips up on every beat from the first beat after the first clip", () => {
    const plan = beatCutPlan([clip("a", 0, 300), clip("b", 300, 300), clip("c", 600, 300)], beats, 1);
    expect(plan).toEqual([
      { clip: "a", start: 50, duration: 100 },
      { clip: "b", start: 150, duration: 100 },
      { clip: "c", start: 250, duration: 100 },
    ]);
  });
  it("can last several beats", () => {
    const plan = beatCutPlan([clip("a", 0, 300), clip("b", 300, 300)], beats, 4);
    expect(plan[1]).toEqual({ clip: "b", start: 450, duration: 400 });
  });
  it("takes fewer beats when the source runs out, and waits when even one is too long", () => {
    const plan = beatCutPlan([clip("a", 0, 300, 250), clip("b", 300, 300, 60), clip("c", 600, 300)], beats, 4);
    expect(plan[0]).toEqual({ clip: "a", start: 50, duration: 200 });
    expect(plan[1]).toEqual({ clip: "b", start: 250, duration: 60 });
    expect(plan[2]!.start).toBe(350);
  });
  it("puts clips past the last beat back to back", () => {
    const plan = beatCutPlan([clip("a", 0, 300), clip("b", 300, 300), clip("c", 600, 70)], beats.slice(0, 3), 1);
    expect(plan[1]).toEqual({ clip: "b", start: 150, duration: 100 });
    expect(plan[2]).toEqual({ clip: "c", start: 250, duration: 70 });
  });
  it("does nothing without a beat after the clips start", () => {
    expect(beatCutPlan([clip("a", 5000, 300)], beats, 1)).toEqual([]);
  });
});
