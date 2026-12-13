import { describe, expect, it } from "vitest";
import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { hasOwnSound } from "./sound";

const view = {
  media: [
    { id: "cam", fingerprint: "v1:a", hasAudio: true },
    { id: "logo", fingerprint: "v1:b", hasAudio: false },
    { id: "nest", fingerprint: "seq:s1", hasAudio: true },
  ],
} as unknown as ProjectView;
const clip = (media: string, extra: Partial<ClipView> = {}) => ({ id: "c", media, ...extra }) as ClipView;

describe("hasOwnSound", () => {
  it("is true only for clips that play a file with sound", () => {
    const sound = hasOwnSound(view);
    expect(sound(clip("cam"))).toBe(true);
    expect(sound(clip("logo"))).toBe(false);
    expect(sound(clip("nest"))).toBe(false);
    expect(sound(clip("cam", { silent: true }))).toBe(false);
    expect(sound(clip("cam", { freeze: true }))).toBe(false);
    expect(sound(clip("cam", { adjustment: true }))).toBe(false);
  });
});
