import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { favouriteCounts, favouritesOf } from "./favourites";

const view = {
  favourites: [
    { id: "f1", media: "m1", from: 0, to: 10 },
    { id: "f2", media: "m2", from: 0, to: 10 },
    { id: "f3", media: "m1", from: 20, to: 30, name: "Laugh" },
  ],
} as unknown as ProjectView;

describe("favourites", () => {
  it("lists one file's favourites and counts them per file", () => {
    expect(favouritesOf(view, "m1").map((f) => f.id)).toEqual(["f1", "f3"]);
    expect(favouritesOf(view, null)).toEqual([]);
    expect(favouritesOf({} as ProjectView, "m1")).toEqual([]);
    expect([...favouriteCounts(view)]).toEqual([
      ["m1", 2],
      ["m2", 1],
    ]);
  });
});
