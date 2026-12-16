import { afterEach, describe, expect, it } from "vitest";
import { canPickColour, normaliseHex, pickScreenColour } from "./eyedropper";

const g = globalThis as unknown as { EyeDropper?: unknown };

afterEach(() => {
  delete g.EyeDropper;
});

describe("eyedropper", () => {
  it("reads the colour forms browsers give", () => {
    expect(normaliseHex("#F0A63A")).toBe("#f0a63a");
    expect(normaliseHex("#abc")).toBe("#aabbcc");
    expect(normaliseHex("rgb(240, 166, 58)")).toBe("#f0a63a");
    expect(normaliseHex("rgba(0,0,0,0.5)")).toBe("#000000");
    expect(normaliseHex("red")).toBeNull();
  });

  it("hides itself where the browser has no eyedropper", async () => {
    expect(canPickColour()).toBe(false);
    expect(await pickScreenColour()).toBeNull();
  });

  it("gives the picked colour, or nothing on Esc", async () => {
    let cancel = false;
    g.EyeDropper = class {
      open() {
        return cancel ? Promise.reject(new DOMException("aborted", "AbortError")) : Promise.resolve({ sRGBHex: "#5FB4D6" });
      }
    };
    expect(canPickColour()).toBe(true);
    expect(await pickScreenColour()).toBe("#5fb4d6");
    cancel = true;
    expect(await pickScreenColour()).toBeNull();
  });
});
