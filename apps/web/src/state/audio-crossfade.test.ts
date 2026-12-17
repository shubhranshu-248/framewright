import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { audioCutNear } from "./audio-crossfade";

const c = (id: string, start: number, duration: number, dissolve?: number) => ({ id, start: start * S, duration: duration * S, dissolve });
const view = (locked = false) =>
  ({
    tracks: [
      { id: "V1", name: "V1", kind: "video", clips: [c("a", 0, 4), c("b", 4, 6)] },
      { id: "A1", name: "A1", kind: "audio", locked, clips: [c("m2", 10, 5, S / 2), c("m1", 0, 10)] },
      { id: "A2", name: "A2", kind: "audio", clips: [c("v1", 0, 3), c("v2", 3.5, 3), c("v3", 6.5, 2)] },
    ],
  }) as unknown as ProjectView;

describe("audio crossfade", () => {
  it("finds the nearest touching cut on an audio track", () => {
    expect(audioCutNear(view(), 6.4 * S)).toMatchObject({ clip: "v3", track: "A2", crossfade: 0, duration: 2 * S });
    expect(audioCutNear(view(), 9.5 * S)).toMatchObject({ clip: "m2", track: "A1", crossfade: S / 2 });
  });

  it("skips video tracks, gaps, far cuts and locked tracks", () => {
    expect(audioCutNear(view(), 4 * S)).toBeNull();
    expect(audioCutNear(view(), 3.2 * S)).toBeNull();
    expect(audioCutNear(view(), 12 * S)).toBeNull();
    expect(audioCutNear(view(true), 10 * S)).toBeNull();
  });
});
