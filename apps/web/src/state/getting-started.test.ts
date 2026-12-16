import { beforeEach, describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { gettingStartedSteps, useGettingStarted } from "./getting-started";

const view = (media: number, clips: { title?: unknown; adjustment?: boolean }[]) =>
  ({ media: Array.from({ length: media }, (_, i) => ({ id: `m${i}` })), tracks: [{ clips }] }) as unknown as ProjectView;

describe("getting started", () => {
  beforeEach(() => localStorage.clear());

  it("ticks each step off as it happens", () => {
    const done = (v: ProjectView | null, e = false) => gettingStartedSteps(v, e).map((s) => s.done);
    expect(done(null)).toEqual([false, false, false, false]);
    expect(done(view(1, []))).toEqual([true, false, false, false]);
    expect(done(view(1, [{}]))).toEqual([true, true, false, false]);
    expect(done(view(1, [{}, { title: {} }]))).toEqual([true, true, true, false]);
    expect(done(view(1, [{}, { title: {} }]), true)).toEqual([true, true, true, true]);
  });

  it("does not count a title or adjustment clip as footage", () => {
    expect(gettingStartedSteps(view(0, [{ title: {} }, { adjustment: true }]), false)[1]!.done).toBe(false);
  });

  it("remembers being closed and the first export", () => {
    useGettingStarted.getState().hide();
    useGettingStarted.getState().markExported();
    expect(localStorage.getItem("fw.gettingStarted")).toBe("1");
    expect(localStorage.getItem("fw.exportedOnce")).toBe("1");
    expect(useGettingStarted.getState().hidden).toBe(true);
  });
});
