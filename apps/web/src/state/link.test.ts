import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { storedLinkedSelection, withLinked } from "./link";

const view = {
  tracks: [
    { id: "V1", clips: [{ id: "a", link: "L1" }, { id: "b" }, { id: "c", link: "L2" }] },
    { id: "A1", clips: [{ id: "sa", link: "L1" }, { id: "sc", link: "L2" }, { id: "sx", link: "L2" }] },
  ],
} as unknown as ProjectView;

describe("linked clips", () => {
  it("adds every clip linked to the picked ones", () => {
    expect(withLinked(view, ["a"])).toEqual(["a", "sa"]);
    expect(withLinked(view, ["sc", "b"])).toEqual(["sc", "b", "c", "sx"]);
    expect(withLinked(view, ["b"])).toEqual(["b"]);
  });

  it("linked selection is on unless turned off", () => {
    expect(storedLinkedSelection(() => null)).toBe(true);
    expect(storedLinkedSelection(() => "0")).toBe(false);
    expect(
      storedLinkedSelection(() => {
        throw new Error("blocked");
      }),
    ).toBe(true);
  });
});
