import { afterEach, describe, expect, it, vi } from "vitest";
import { canUsePicker, pickFiles, resetPicker } from "./file-links";

const w = globalThis as unknown as { window?: Record<string, unknown> };

describe("file window fallback", () => {
  afterEach(() => {
    resetPicker();
    delete w.window;
    vi.restoreAllMocks();
  });

  it("uses the plain file window when there is no picker", async () => {
    w.window = {};
    expect(canUsePicker()).toBe(false);
    expect(await pickFiles()).toBeNull();
  });

  it("stops trying the picker after it fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const picker = vi.fn(() => Promise.reject(new TypeError("bad accept")));
    w.window = { showOpenFilePicker: picker };
    expect(canUsePicker()).toBe(true);
    expect(await pickFiles()).toBeNull();
    expect(canUsePicker()).toBe(false);
    expect(await pickFiles()).toBeNull();
    expect(picker).toHaveBeenCalledTimes(1);
  });

  it("keeps the picker after a cancel", async () => {
    const abort = Object.assign(new Error("cancel"), { name: "AbortError" });
    w.window = { showOpenFilePicker: () => Promise.reject(abort) };
    expect(await pickFiles()).toEqual([]);
    expect(canUsePicker()).toBe(true);
  });
});
