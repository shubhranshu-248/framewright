import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { SOFT_FADE_SECS, softenPlan } from "./soften-cuts";

const f = Math.round(SOFT_FADE_SECS * S);
const c = (id: string, more: Record<string, unknown> = {}) => ({ id, start: 0, duration: 2 * S, fadeIn: 0, fadeOut: 0, dissolve: 0, ...more });
const view = {
  tracks: [
    { id: "v1", kind: "video", clips: [c("v")] },
    { id: "a1", kind: "audio", clips: [c("a"), c("b", { fadeIn: S / 2 }), c("x", { dissolve: S / 4 }), c("short", { duration: f * 2 }), c("done", { fadeIn: 5, fadeOut: 5 })] },
    { id: "a2", kind: "audio", locked: true, clips: [c("l")] },
  ],
} as unknown as ProjectView;

describe("soften cuts", () => {
  it("adds short fades only to sound clip ends that need them", () => {
    expect(softenPlan(view, [])).toEqual([
      { clip: "a", fadeIn: f, fadeOut: f },
      { clip: "b", fadeIn: S / 2, fadeOut: f },
      { clip: "x", fadeIn: 0, fadeOut: f },
    ]);
    expect(softenPlan(view, ["b", "v"])).toEqual([{ clip: "b", fadeIn: S / 2, fadeOut: f }]);
  });
});
