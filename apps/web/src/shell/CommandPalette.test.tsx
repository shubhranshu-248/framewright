import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CommandPalette } from "./CommandPalette";
import { usePalette } from "./commands";

afterEach(() => {
  cleanup();
  usePalette.getState().set(false);
});

describe("command palette", () => {
  it("keeps working while a long name is typed one letter at a time", () => {
    const { container } = render(<CommandPalette />);
    act(() => usePalette.getState().set(true));
    const box = container.querySelector<HTMLInputElement>(".palette__search")!;
    const text = "Extend the selected clip's nearer edge to the playhead, then split it twice";
    for (let i = 1; i <= text.length; i++) fireEvent.change(box, { target: { value: text.slice(0, i) } });
    expect(box.value).toBe(text);
  });

  it("starts at the first match again after the search changes", () => {
    const { container } = render(<CommandPalette />);
    act(() => usePalette.getState().set(true));
    const box = container.querySelector<HTMLInputElement>(".palette__search")!;
    fireEvent.change(box, { target: { value: "s" } });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(container.querySelector("[aria-selected=true]")?.getAttribute("data-index")).toBe("1");
    fireEvent.change(box, { target: { value: "sp" } });
    expect(container.querySelector("[aria-selected=true]")?.getAttribute("data-index")).toBe("0");
  });

  it("closing the dialog twice changes nothing", () => {
    const { container } = render(<CommandPalette />);
    act(() => usePalette.getState().set(true));
    const d = container.querySelector("dialog")!;
    act(() => {
      d.dispatchEvent(new Event("close"));
      d.dispatchEvent(new Event("close"));
    });
    expect(usePalette.getState().open).toBe(false);
  });
});
