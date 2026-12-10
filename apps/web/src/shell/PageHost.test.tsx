import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { useView } from "../state/view";
import { preloadPage, PAGES } from "../pages/registry";

beforeEach(async () => {
  useView.setState({ page: "edit", mounted: new Set(["edit"]), mode: "pro" });
  await Promise.all(PAGES.map((p) => preloadPage(p.id)));
});
afterEach(cleanup);

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("page switching", () => {
  it("shows the chosen page on pointer-down without unmounting the previous one", async () => {
    render(<App />);
    await flush();
    const edit = document.getElementById("page-edit")!;
    expect(edit.hidden).toBe(false);

    fireEvent.pointerDown(screen.getByRole("tab", { name: /Color/ }), { button: 0 });
    await flush();

    const color = document.getElementById("page-color")!;
    expect(color.hidden).toBe(false);
    // The Edit page is still in the document, just hidden: its state survives.
    expect(document.getElementById("page-edit")).toBe(edit);
    expect(edit.hidden).toBe(true);
    expect(screen.getByRole("tab", { name: /Color/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("keeps the same DOM nodes across many switches (no remounts)", async () => {
    render(<App />);
    await flush();
    for (const p of PAGES) {
      fireEvent.pointerDown(screen.getByRole("tab", { name: new RegExp(p.label) }), { button: 0 });
      await flush();
    }
    const before = PAGES.map((p) => document.getElementById(`page-${p.id}`));
    for (const p of [...PAGES].reverse()) {
      fireEvent.pointerDown(screen.getByRole("tab", { name: new RegExp(p.label) }), { button: 0 });
      await flush();
    }
    const after = PAGES.map((p) => document.getElementById(`page-${p.id}`));
    expect(after).toEqual(before);
    expect(after.filter((el) => el && !el.hidden)).toHaveLength(1);
  });

  it("opens pages with Shift+2..7 and moves between tabs with arrow keys", async () => {
    render(<App />);
    await flush();
    fireEvent.keyDown(window, { code: "Digit5", key: "%", shiftKey: true });
    await flush();
    expect(useView.getState().page).toBe("audio");

    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });
    await flush();
    expect(useView.getState().page).toBe("motion");
    expect(document.activeElement?.id).toBe("tab-motion");
  });

  it("ignores page shortcuts while typing in a field", async () => {
    render(<App />);
    await flush();
    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { code: "Digit4", key: "$", shiftKey: true });
    expect(useView.getState().page).toBe("edit");
    input.remove();
  });
});
