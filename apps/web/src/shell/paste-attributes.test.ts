import { beforeEach, describe, expect, it, vi } from "vitest";

const pasted: unknown[] = [];
const view = { tracks: [{ id: "t", clips: [{ id: "a" }, { id: "b" }, { id: "c" }] }] };
const state: { session: unknown; notice?: string } = {
  session: { view: () => view, pasteAttributes: (...a: unknown[]) => pasted.push(a) },
};
vi.mock("../state/project", () => ({ useProject: { getState: () => state, setState: (s: object) => Object.assign(state, s) } }));
let selected: string[] = [];
vi.mock("../state/selection", () => ({ useSelection: { getState: () => ({ clips: selected }) } }));
vi.mock("../state/clipboard", () => ({ attributeSource: () => "a" }));

const { pasteAttributes, openPasteAttributes, usePasteAttributes } = await import("./PasteAttributes");

describe("paste attributes", () => {
  beforeEach(() => {
    pasted.length = 0;
    state.notice = undefined;
    usePasteAttributes.setState({ open: false });
  });
  it("pastes from the copied clip onto the others selected", () => {
    selected = ["a", "b", "c"];
    expect(pasteAttributes(["motion", "audio"])).toBe(true);
    expect(pasted).toEqual([["a", ["b", "c"], ["motion", "audio"]]]);
    expect(state.notice).toBe("Pasted 2 attributes onto 2 clips");
  });
  it("asks for a selection before opening", () => {
    selected = ["a"];
    openPasteAttributes();
    expect(usePasteAttributes.getState().open).toBe(false);
    expect(state.notice).toMatch(/Select the clips/);
    selected = ["b"];
    openPasteAttributes();
    expect(usePasteAttributes.getState().open).toBe(true);
  });
});
