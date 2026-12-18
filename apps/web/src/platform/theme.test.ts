import { beforeEach, describe, expect, it } from "vitest";
import { applyTheme, readTheme, resolveTheme, useTheme } from "./theme";

beforeEach(() => localStorage.clear());

describe("theme", () => {
  it("defaults to dark and ignores unknown values", () => {
    expect(readTheme()).toBe("dark");
    localStorage.setItem("fw.theme", "purple");
    expect(readTheme()).toBe("dark");
  });

  it("follows the system only when asked", () => {
    expect(resolveTheme("system", true)).toBe("light");
    expect(resolveTheme("system", false)).toBe("dark");
    expect(resolveTheme("dark", true)).toBe("dark");
  });

  it("stores the choice and paints it", () => {
    useTheme.getState().set("light");
    expect(localStorage.getItem("fw.theme")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
