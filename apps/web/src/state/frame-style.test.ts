import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { FRAME_PRESETS, frameTargets, presetOf } from "./frame-style";
import { frameUniform, layerUniform } from "../player/compositor";

describe("frame style", () => {
  it("names the preset a frame matches", () => {
    for (const p of FRAME_PRESETS) expect(presetOf(p.frame)).toBe(p.id);
    expect(presetOf(undefined)).toBe("plain");
    expect(presetOf({ radius: 333, border: 0, borderColor: "#ffffff", shadow: 0 })).toBe("custom");
    // With no border, its colour does not matter.
    expect(presetOf({ radius: 160, border: 0, borderColor: "#123456", shadow: 0 })).toBe("rounded");
  });

  it("goes on selected video clips only", () => {
    const view = {
      tracks: [
        { id: "v", kind: "video", clips: [{ id: "a" }, { id: "t", title: { text: "x" } }, { id: "adj", adjustment: true }, { id: "b" }] },
        { id: "s", kind: "audio", clips: [{ id: "snd" }] },
      ],
    } as unknown as ProjectView;
    expect(frameTargets(view, "a", ["t", "adj", "snd", "b"])).toEqual(["a", "b"]);
    expect(frameTargets(view, "b", [])).toEqual(["b"]);
  });

  it("puts the blurred fill flag after the frame", () => {
    const f = new Float32Array(layerUniform({ opacity: 1, blend: "normal", blurFill: true }, 0, 2));
    expect(f[332 / 4]).toBe(1);
    expect(f[304 / 4 + 3]).toBe(0);
    const adj = new Float32Array(layerUniform({ opacity: 1, blend: "normal", adjust: true, blurFill: true }, 0, 2));
    expect(adj[332 / 4]).toBe(0);
  });

  it("packs the shader values", () => {
    expect(Array.from(frameUniform(undefined))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    const u = Array.from(frameUniform({ radius: 1000, border: 30, borderColor: "#ff8000", shadow: 500 }));
    expect(u.slice(0, 4)).toEqual([1, Math.fround(0.03), 0.5, 1]);
    expect(u[4]).toBe(1);
    expect(u[5]).toBeCloseTo(128 / 255, 5);
    expect(u[6]).toBe(0);
  });
});
