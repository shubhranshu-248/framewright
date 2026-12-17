import { describe, expect, it } from "vitest";
import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { canRetime, speedFor, speedText, useClipDuration } from "./clip-duration";

const media = { media: [
  { id: "v", hasVideo: true, hasAudio: true, still: false, fingerprint: "abc" },
  { id: "p", hasVideo: true, hasAudio: false, still: true, fingerprint: "def" },
  { id: "q", hasVideo: true, hasAudio: false, still: false, fingerprint: "seq:1" },
] } as unknown as ProjectView;
const clip = (extra: Partial<ClipView>) => ({ id: "c", media: "v", start: 0, duration: 1000, ...extra }) as ClipView;

describe("clip duration", () => {
  it("finds the speed that fits a new length", () => {
    expect(speedFor({ duration: 1000 }, 500)).toBe(2000);
    expect(speedFor({ duration: 1000 }, 2000)).toBe(500);
    expect(speedFor({ duration: 1000, speed: 2000 }, 1000)).toBe(2000);
    expect(speedFor({ duration: 1000, speed: 2000 }, 4000)).toBe(500);
  });

  it("refuses speeds past 10× or under 0.1×, and no length", () => {
    expect(speedFor({ duration: 1000 }, 99)).toBeNull();
    expect(speedFor({ duration: 1000 }, 10_500)).toBeNull();
    expect(speedFor({ duration: 1000 }, 0)).toBeNull();
  });

  it("retimes only moving footage from a file", () => {
    expect(canRetime(media, clip({}))).toBe(true);
    expect(canRetime(media, clip({ media: "p" }))).toBe(false);
    expect(canRetime(media, clip({ media: "q" }))).toBe(false);
    expect(canRetime(media, clip({ title: { text: "Hi" } as never }))).toBe(false);
    expect(canRetime(media, clip({ freeze: true as never }))).toBe(false);
  });

  it("writes speeds plainly", () => {
    expect(speedText(2000)).toBe("2×");
    expect(speedText(1250)).toBe("1.25×");
  });

  it("closing twice changes nothing", () => {
    useClipDuration.getState().open("c");
    useClipDuration.getState().close();
    const before = useClipDuration.getState();
    useClipDuration.getState().close();
    expect(useClipDuration.getState()).toBe(before);
  });
});
