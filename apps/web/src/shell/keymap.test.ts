import { describe, expect, it } from "vitest";
import { comboOf, eventFor, mapped } from "./keymap";

const press = (key: string, code: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {}) =>
  comboOf({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("comboOf", () => {
  it("names presses as the help writes them", () => {
    expect(press("k", "KeyK", { ctrlKey: true })).toBe("Ctrl+K");
    expect(press("k", "KeyK", { metaKey: true })).toBe("Ctrl+K");
    expect(press("©", "KeyG", { altKey: true })).toBe("Alt+G");
    expect(press("F", "KeyF", { shiftKey: true })).toBe("Shift+F");
    expect(press(" ", "Space")).toBe("Space");
    expect(press("ArrowLeft", "ArrowLeft", { altKey: true })).toBe("Alt+←");
    expect(press("Delete", "Delete", { shiftKey: true })).toBe("Shift+Delete");
    expect(press("Shift", "ShiftLeft", { shiftKey: true })).toBeNull();
  });
});

describe("eventFor", () => {
  it("presses the key a combo names", () => {
    expect(eventFor("S")).toMatchObject({ key: "s", code: "KeyS", ctrlKey: false });
    expect(eventFor("Shift+F")).toMatchObject({ key: "F", code: "KeyF", shiftKey: true });
    expect(eventFor("Alt+G")).toMatchObject({ key: "g", code: "KeyG", altKey: true });
    expect(eventFor("+")).toMatchObject({ key: "+", ctrlKey: false });
    expect(eventFor("Ctrl+/")).toMatchObject({ key: "/", ctrlKey: true });
    expect(eventFor("Shift+Delete")).toMatchObject({ key: "Delete", shiftKey: true });
  });
  it("round-trips through comboOf", () => {
    for (const c of ["S", "Ctrl+K", "Shift+F", "Alt+G", "Ctrl+Alt+V", "Shift+Delete", "Ctrl+/"]) {
      const e = eventFor(c);
      expect(comboOf({ key: e.key!, code: e.code!, ctrlKey: !!e.ctrlKey, metaKey: false, altKey: !!e.altKey, shiftKey: !!e.shiftKey })).toBe(c);
    }
  });
});

describe("mapped", () => {
  it("uses the layout, lets your own keys win, and ignores keys mapped to themselves", () => {
    expect(mapped("Ctrl+K", { layout: "premiere", own: {} })).toBe("S");
    expect(mapped("Ctrl+K", { layout: "framewright", own: {} })).toBeNull();
    expect(mapped("Ctrl+K", { layout: "premiere", own: { "Ctrl+K": "D" } })).toBe("D");
    expect(mapped("Shift+Delete", { layout: "premiere", own: {} })).toBeNull();
    expect(mapped("X", { layout: "framewright", own: { X: "S" } })).toBe("S");
  });
});
