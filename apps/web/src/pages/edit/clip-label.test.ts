import { describe, expect, it } from "vitest";
import type { ClipView } from "@framewright/engine-wasm";
import { clipsLabelled } from "./ClipLabel";
import { clipColour, LABEL_COLOURS } from "../../timeline/labels";

const c = (id: string, label?: ClipView["label"]) => ({ id, label }) as ClipView;

describe("clip colour labels", () => {
  it("finds every clip of a colour across tracks", () => {
    const view = { tracks: [{ clips: [c("a", "red"), c("b")] }, { clips: [c("c", "red"), c("d", "blue")] }] };
    expect(clipsLabelled(view, "red")).toEqual(["a", "c"]);
  });
  it("draws labelled clips in their colour", () => {
    expect(clipColour("green", "#000")).toBe(LABEL_COLOURS.green.hex);
    expect(clipColour(undefined, "#123")).toBe("#123");
  });
});
