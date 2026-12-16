import { beforeEach, describe, expect, it } from "vitest";
import { MAX_COLOURS, cleanKit, cleanLook, lookOf, useBrandKit, withColour, withStyle } from "./brand-kit";

const look = { size: 60, color: "#f0a63a", x: 80, y: 840, backdrop: true, font: "sans" as const, weight: 700, align: "left" as const, outline: 2, animation: "rise" as const };

describe("brand kit", () => {
  beforeEach(() => {
    localStorage.clear();
    useBrandKit.setState({ styles: [], colours: [] });
  });

  it("keeps a title's look without its words", () => {
    const l = lookOf({ text: "Hello", wordsShown: 1, activeWord: 0, ...look });
    expect(l).toEqual(look);
    expect("text" in l).toBe(false);
  });

  it("cleans looks from files, clamping values and dropping unknown ones", () => {
    expect(cleanLook({ ...look, size: 9000, weight: 1234, font: "comic", animation: "teleport", color: "#F0A63A" })).toEqual({
      size: 400,
      color: "#f0a63a",
      x: 80,
      y: 840,
      backdrop: true,
      weight: 900,
      align: "left",
      outline: 2,
    });
    expect(cleanLook({ ...look, color: "orange" })).toBeNull();
    expect(cleanLook(null)).toBeNull();
  });

  it("cleans whole kits: unique names, valid colours, caps", () => {
    const kit = cleanKit({
      styles: [{ name: " Lower third ", look }, { name: "lower THIRD", look }, { name: "", look }, { name: "Bad", look: { size: "big" } }],
      colours: ["#FFFFFF", "#ffffff", "red", ...Array.from({ length: 20 }, (_, i) => `#0000${(i + 16).toString(16)}`)],
    });
    expect(kit.styles.map((s) => s.name)).toEqual(["Lower third"]);
    expect(kit.colours[0]).toBe("#ffffff");
    expect(kit.colours.length).toBe(MAX_COLOURS);
    expect(cleanKit("nonsense")).toEqual({ styles: [], colours: [] });
  });

  it("replaces a style of the same name and puts it first", () => {
    let kit = withStyle({ styles: [], colours: [] }, "A", look);
    kit = withStyle(kit, "B", look);
    kit = withStyle(kit, "a", { ...look, size: 90 });
    expect(kit.styles.map((s) => [s.name, s.look.size])).toEqual([
      ["a", 90],
      ["B", 60],
    ]);
    expect(withColour(kit, "#ABCDEF").colours).toEqual(["#abcdef"]);
    expect(withColour(kit, "nope")).toBe(kit);
  });

  it("saves to storage, exports and imports", () => {
    const s = useBrandKit.getState();
    s.saveStyle("Name strip", look);
    s.addColour("#5FB4D6");
    expect(JSON.parse(localStorage.getItem("fw.brandKit")!).styles[0].name).toBe("Name strip");
    const file = useBrandKit.getState().exportKit();
    useBrandKit.setState({ styles: [], colours: [] });
    expect(useBrandKit.getState().importKit(file)).toEqual({ styles: 1, colours: 1 });
    expect(useBrandKit.getState().colours).toEqual(["#5fb4d6"]);
    useBrandKit.getState().removeStyle("Name strip");
    expect(useBrandKit.getState().styles).toEqual([]);
  });
});
