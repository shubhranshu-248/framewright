import { describe, expect, it } from "vitest";
import { tipParts } from "./tooltip";

describe("tipParts", () => {
  it("splits a trailing shortcut into a key cap", () => {
    expect(tipParts("Search every command (Ctrl+K)")).toEqual({ text: "Search every command", keys: "Ctrl+K" });
    expect(tipParts("Add a title at the playhead (T)")).toEqual({ text: "Add a title at the playhead", keys: "T" });
    expect(tipParts("Fit (\\)")).toEqual({ text: "Fit", keys: "\\" });
  });
  it("keeps ordinary brackets as text", () => {
    expect(tipParts("Export (last 10 s)")).toEqual({ text: "Export (last 10 s)", keys: null });
    expect(tipParts("Loudness (one undo step)")).toEqual({ text: "Loudness (one undo step)", keys: null });
  });
});
