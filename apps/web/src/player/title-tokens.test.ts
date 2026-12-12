import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S } from "@framewright/engine-wasm";
import { clock, fillTokens, hasTokens } from "./title-tokens";

const view = { fpsNum: 25, fpsDen: 1, markers: [{ id: "b", at: 10 * S, name: "Results" }, { id: "a", at: 0, name: "Intro" }] };

describe("title tokens", () => {
  it("formats clocks", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(75.9)).toBe("1:15");
    expect(clock(3725)).toBe("1:02:05");
  });
  it("fills countdown, elapsed, timecode and chapter as the title plays", () => {
    const text = "{countdown} left | {elapsed} | {timecode} | {chapter}";
    expect(fillTokens(text, view, 5, 15, 5)).toBe("0:10 left | 0:00 | 00:00:05:00 | Intro");
    expect(fillTokens(text, view, 5, 15, 12.5)).toBe("0:03 left | 0:07 | 00:00:12:12 | Results");
    expect(fillTokens("Hi {name}", view, 0, 1, 0)).toBe("Hi {name}");
    expect(hasTokens("Hi {name}")).toBe(false);
    expect(hasTokens("{countdown}")).toBe(true);
  });
});
