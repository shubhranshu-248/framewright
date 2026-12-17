import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { mutable } from "./clip-mute";

const view = {
  media: [
    { id: "cam", hasAudio: true, fingerprint: "cam" },
    { id: "pic", hasAudio: false, fingerprint: "pic" },
  ],
  tracks: [
    { id: "V1", kind: "video", clips: [{ id: "a", media: "cam" }, { id: "p", media: "pic" }, { id: "d", media: "cam", silent: true }, { id: "t", media: "", title: {} }] },
    { id: "A1", kind: "audio", locked: true, clips: [{ id: "l", media: "cam" }] },
    { id: "A2", kind: "audio", clips: [{ id: "m", media: "cam", muted: true }] },
  ],
} as unknown as ProjectView;

describe("mute clips", () => {
  it("keeps only clips with sound of their own on unlocked tracks", () => {
    expect(mutable(view, ["a", "p", "d", "t", "l", "m"]).map((c) => c.id)).toEqual(["a", "m"]);
    expect(mutable(view, ["p"])).toEqual([]);
  });
});
