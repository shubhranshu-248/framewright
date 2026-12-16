import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { rangePoints, selectionSpan } from "./range-points";

const c = (id: string, start: number, len: number) => ({ id, start: start * S, duration: len * S });
const view = { tracks: [{ id: "V1", clips: [c("a", 0, 4), c("b", 4, 6)] }, { id: "A1", clips: [c("m", 2, 3)] }] } as unknown as ProjectView;

describe("export range points", () => {
  it("spans the selected clips", () => {
    expect(selectionSpan(view, ["b", "m"])).toEqual([2, 10]);
    expect(selectionSpan(view, [])).toBeNull();
  });

  it("lists In/Out, selection edges and markers in time order without repeats", () => {
    const pts = rangePoints(10, [{ secs: 2, name: "" }, { secs: 7, name: "Ad" }, { secs: 12, name: "late" }], { in: 1, out: 7 }, [2, 10]);
    expect(pts).toEqual([
      { secs: 1, label: "Timeline In" },
      { secs: 2, label: "Selection start" },
      { secs: 7, label: "Timeline Out" },
    ]);
  });
});
