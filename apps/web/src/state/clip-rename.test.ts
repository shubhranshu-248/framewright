import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { startingName } from "./clip-rename";

const view = {
  tracks: [{ id: "V1", clips: [{ id: "a", name: "Intro" }, { id: "b", name: "Intro" }, { id: "c" }] }],
} as unknown as ProjectView;

describe("clip rename", () => {
  it("starts with the shared name, else empty", () => {
    expect(startingName(view, ["a"])).toBe("Intro");
    expect(startingName(view, ["a", "b"])).toBe("Intro");
    expect(startingName(view, ["a", "c"])).toBe("");
    expect(startingName(view, ["c"])).toBe("");
  });
});
