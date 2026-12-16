import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { ROW_H, contentHeight, rowAt, rows } from "../timeline/layout";
import { stepTrackSize, useTrackSize } from "./track-size";

const view = { tracks: [{ id: "V1", kind: "video", name: "V1", clips: [] }, { id: "A1", kind: "audio", name: "A1", clips: [] }] } as unknown as ProjectView;

describe("track size", () => {
  it("changes the row height everywhere the timeline measures", () => {
    useTrackSize.getState().set("large");
    expect(ROW_H).toBe(64);
    expect(rows(view).map((r) => [r.y, r.h])).toEqual([
      [24, 64],
      [90, 64],
    ]);
    expect(contentHeight(view)).toBe(24 + 64 * 2 + 2);
    expect(rowAt(view, 100)?.track.id).toBe("A1");
    expect(localStorage.getItem("fw.trackSize")).toBe("large");
  });

  it("steps within the sizes", () => {
    useTrackSize.getState().set("huge");
    stepTrackSize(1);
    expect(useTrackSize.getState().size).toBe("huge");
    stepTrackSize(-1);
    stepTrackSize(-1);
    stepTrackSize(-1);
    stepTrackSize(-1);
    expect(useTrackSize.getState().size).toBe("small");
    expect(ROW_H).toBe(28);
    useTrackSize.getState().set("medium");
  });
});
