import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { flattenView } from "../player/compound";
import { videoLayersAt } from "../player/resolve";
import { clipMenuState } from "../timeline/clip-menu";
import { enableTargets } from "./clip-enable";

const base = { opacity: 1000, blend: "normal" as const, volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, sourceIn: 0, duration: 4 * S };
const view = {
  name: "t", fpsNum: 30, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000,
  media: [{ id: "m", name: "a.mp4", fingerprint: "f", hasVideo: true, hasAudio: true, duration: 10 * S }],
  tracks: [
    { id: "v1", kind: "video", name: "V1", clips: [{ id: "a", media: "m", start: 0, ...base }] },
    { id: "v2", kind: "video", name: "V2", clips: [{ id: "b", media: "m", start: 0, ...base, disabled: true }] },
  ],
} as unknown as ProjectView;

describe("switched-off clips", () => {
  it("are left out of what plays and exports", () => {
    const flat = flattenView(view);
    expect(flat.tracks.map((t) => t.clips.map((c) => c.id))).toEqual([["a"], []]);
    expect(videoLayersAt(view, 1).map((l) => l.clipId)).toEqual(["a"]);
  });
  it("leave a view with none off untouched", () => {
    const on = { ...view, tracks: [view.tracks[0]!] } as ProjectView;
    expect(flattenView(on)).toBe(on);
  });
  it("act on the selection, or the right-clicked clip alone", () => {
    expect(enableTargets(["a", "b"], "a")).toEqual(["a", "b"]);
    expect(enableTargets(["a"], "b")).toEqual(["b"]);
    expect(enableTargets(["a"])).toEqual(["a"]);
  });
  it("make the clip menu offer to switch them back on", () => {
    expect(clipMenuState(view, "b", [], 1)?.off).toBe(true);
    expect(clipMenuState(view, "a", ["a", "b"], 1)?.off).toBe(false);
  });
});
