import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, NO_EFFECTS, type ProjectView } from "@framewright/engine-wasm";
import { layerUniform } from "./compositor";
import { videoLayersAt } from "./resolve";
import { FLIP_HORIZONTAL, FLIP_VERTICAL, toggledFlip } from "../state/flip";

const base = { opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 };
const view: ProjectView = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
  media: [],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [{ id: "a", media: "m1", start: 0, sourceIn: 0, duration: 10 * S, ...base, flip: 3 }] },
    { id: "v2", kind: "video", name: "V2", clips: [{ id: "t", media: "", start: 0, sourceIn: 0, duration: 10 * S, ...base, title: { text: "Hi" }, flip: 1 } as never] },
  ],
};

describe("flip", () => {
  it("goes in fx7.z as the flip bits", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1, effects: NO_EFFECTS, flip: 3 }, 0, 0));
    expect(f[408 / 4]).toBe(3);
    expect(new Float32Array(layerUniform({ opacity: 1, blend: "normal", time: 1 }, 0, 0))[408 / 4]).toBe(0);
  });
  it("reaches the clip's layer but never a title's", () => {
    const layers = videoLayersAt(view, 1);
    expect(layers.find((l) => l.clipId === "a")?.flip).toBe(3);
    expect(layers.find((l) => l.clipId === "t")?.flip).toBeUndefined();
  });
  it("toggles one direction at a time", () => {
    expect(toggledFlip(undefined, FLIP_HORIZONTAL)).toBe(1);
    expect(toggledFlip(1, FLIP_VERTICAL)).toBe(3);
    expect(toggledFlip(3, FLIP_HORIZONTAL)).toBe(2);
    expect(toggledFlip(2, FLIP_VERTICAL)).toBe(0);
  });
});
