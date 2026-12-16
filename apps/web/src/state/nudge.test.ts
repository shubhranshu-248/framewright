import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { nudgePlan } from "./nudge";

const c = (id: string, start: number) => ({ id, start: start * S, duration: S });
const view = (fpsNum: number, fpsDen = 1) =>
  ({
    fpsNum,
    fpsDen,
    tracks: [
      { id: "V1", clips: [c("a", 0), c("b", 5)] },
      { id: "V2", locked: true, clips: [c("l", 6)] },
      { id: "A1", clips: [c("m", 2)] },
    ],
  }) as unknown as ProjectView;

describe("nudge", () => {
  it("moves the selected clips one frame on unlocked tracks", () => {
    expect(nudgePlan(view(25), ["b", "m", "l"], 1)).toEqual([
      { clip: "b", track: "V1", start: 5 * S + S / 25 },
      { clip: "m", track: "A1", start: 2 * S + S / 25 },
    ]);
    expect(nudgePlan(view(30), ["b"], -10)).toEqual([{ clip: "b", track: "V1", start: 5 * S - S / 3 }]);
  });

  it("rounds NTSC frames to whole flicks", () => {
    const [m] = nudgePlan(view(30000, 1001), ["m"], 1)!;
    expect(Number.isInteger(m!.start)).toBe(true);
    expect(m!.start - 2 * S).toBe(Math.round((S * 1001) / 30000));
  });

  it("refuses to go before the start", () => {
    expect(nudgePlan(view(25), ["a"], -1)).toBeNull();
  });
});
