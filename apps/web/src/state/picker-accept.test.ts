import { describe, expect, it } from "vitest";
import { PICKER_ACCEPT } from "./file-links";

describe("Import window file types", () => {
  it("lists extensions for every kind", () => {
    for (const [mime, exts] of Object.entries(PICKER_ACCEPT)) {
      expect(exts.length, mime).toBeGreaterThan(0);
      for (const e of exts) expect(e).toMatch(/^\.[a-z0-9]+$/);
    }
  });
  it("covers the common phone and camera formats", () => {
    const all = Object.values(PICKER_ACCEPT).flat();
    for (const e of [".mp4", ".mov", ".webm", ".mkv", ".mp3", ".m4a", ".wav", ".png", ".jpg"]) expect(all).toContain(e);
  });
});
