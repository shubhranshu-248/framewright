import { beforeEach, describe, expect, it } from "vitest";
import { MAX_RECENT, installColourMemory, swatches, useRecentColours, withRecent } from "./recent-colours";

describe("recent colours", () => {
  beforeEach(() => useRecentColours.setState({ colours: [] }));
  it("keeps the newest first, without repeats, up to the limit", () => {
    expect(withRecent(["#111111", "#222222"], "#222222")).toEqual(["#222222", "#111111"]);
    expect(withRecent([], "#ABCDEF")).toEqual(["#abcdef"]);
    expect(withRecent(["#111111"], "red")).toEqual(["#111111"]);
    const many = Array.from({ length: 20 }, (_, i) => `#0000${String(i).padStart(2, "0")}`);
    expect(many.reduce((l, c) => withRecent(l, c), [] as string[])).toHaveLength(MAX_RECENT);
  });
  it("puts brand colours first", () => {
    expect(swatches(["#F0A63A"], ["#ffffff", "#f0a63a"])).toEqual(["#f0a63a", "#ffffff"]);
  });
  it("remembers colours picked in any colour input", () => {
    const off = installColourMemory();
    const input = document.createElement("input");
    input.type = "color";
    document.body.append(input);
    input.value = "#5fb4d6";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    expect(useRecentColours.getState().colours[0]).toBe("#5fb4d6");
    off();
    input.remove();
  });
});
