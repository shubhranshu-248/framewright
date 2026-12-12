import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { videoLayersAt } from "./resolve";
import { isDrawn } from "./title";

const base = { opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 };
const view: ProjectView = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
  media: [],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [{ id: "a", media: "m1", start: 0, sourceIn: 0, duration: 10 * S, ...base }] },
    { id: "v2", kind: "video", name: "V2", clips: [{
      id: "adj", media: "", start: 2 * S, sourceIn: 0, duration: 4 * S, ...base, adjustment: true,
      grade: { exposure: 0, contrast: 1000, saturation: 0, temperature: 0, tint: 0, lift: 0, gamma: 1000, gain: 1000 },
      transform: { x: 100, y: 0, scale: 500, rotation: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 },
    }] },
  ],
};

describe("adjustment layers", () => {
  it("sit above the clips they change, drawn by the app and never moved", () => {
    const layers = videoLayersAt(view, 3);
    expect(layers.map((l) => l.clipId)).toEqual(["a", "adj"]);
    const adj = layers[1]!;
    expect(adj.adjust).toBe(true);
    expect(adj.transform).toBeUndefined();
    expect(adj.grade?.saturation).toBe(0);
    expect(isDrawn(adj)).toBe(true);
    expect(isDrawn(layers[0]!)).toBe(false);
  });

  it("only while they play", () => {
    expect(videoLayersAt(view, 7).map((l) => l.clipId)).toEqual(["a"]);
  });
});
