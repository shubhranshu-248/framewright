import { describe, expect, it } from "vitest";
import type { MediaView } from "@framewright/engine-wasm";
import { replaceChoices } from "./ReplaceMedia";

const m = (id: string, name: string, hasVideo: boolean, hasAudio: boolean) => ({ id, name, hasVideo, hasAudio }) as MediaView;

describe("replace media choices", () => {
  it("offers picture for video clips and sound for audio clips, by name, never itself", () => {
    const all = [m("a", "zoom.mp4", true, true), m("b", "song.wav", false, true), m("c", "logo.png", true, false), m("d", "beach.mp4", true, true)];
    expect(replaceChoices(all, "video", "a").map((x) => x.id)).toEqual(["d", "c"]);
    expect(replaceChoices(all, "audio", "a").map((x) => x.id)).toEqual(["d", "b"]);
  });
});
