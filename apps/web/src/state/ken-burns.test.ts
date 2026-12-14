import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { photosFor, slowZoomKeys } from "./ken-burns";

describe("slowZoomKeys", () => {
  it("zooms in, then out on the next photo, over the photo's whole time", () => {
    const a = slowZoomKeys({ sourceIn: 0, duration: 4000 }, 0);
    expect(a.map((k) => [k.at, k.transform.scale])).toEqual([
      [0, 1000],
      [4000, 1120],
    ]);
    const b = slowZoomKeys({ sourceIn: 100, duration: 4000, speed: 2000 }, 1);
    expect(b.map((k) => [k.at, k.transform.scale])).toEqual([
      [100, 1120],
      [8100, 1000],
    ]);
    expect(a[0]!.ease).toBe("in-out");
  });
  it("drifts within the spare room, alternating sides", () => {
    const x = (i: number) => slowZoomKeys({ sourceIn: 0, duration: 10 }, i).find((k) => k.transform.scale > 1000)!.transform.x;
    expect(Math.abs(x(0))).toBeLessThanOrEqual(60);
    expect(Math.sign(x(0))).toBe(-Math.sign(x(2)));
  });
});

describe("photosFor", () => {
  const view = {
    media: [
      { id: "p", still: true },
      { id: "v", still: false },
    ],
    tracks: [
      { kind: "video", clips: [{ id: "b", media: "p", start: 10 }, { id: "a", media: "p", start: 0 }, { id: "c", media: "v", start: 20 }] },
    ],
  } as unknown as ProjectView;
  it("takes the selected photos, or every photo when none is selected", () => {
    expect(photosFor(view, []).map((c) => c.id)).toEqual(["a", "b"]);
    expect(photosFor(view, ["b", "c"]).map((c) => c.id)).toEqual(["b"]);
  });
});
