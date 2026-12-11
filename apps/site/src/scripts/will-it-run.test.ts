import { describe, expect, it } from "vitest";
import { TIER_TEXT, detectOs } from "./will-it-run";

describe("download page check", () => {
  it("detects the visitor's OS from the user agent", () => {
    expect(detectOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131")).toBe("windows");
    expect(detectOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe("mac");
    expect(detectOs("Mozilla/5.0 (Linux; Android 14; Pixel 8)")).toBe("android");
    expect(detectOs("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe("ios");
    expect(detectOs("Mozilla/5.0 (X11; Linux x86_64)")).toBe("linux");
  });
  it("has words for every tier the editor can report", () => {
    for (const t of ["high", "mid", "low", "tablet", "phone", "unsupported"]) expect(TIER_TEXT[t]).toBeDefined();
  });
});
