import { describe, expect, it } from "vitest";
import { markedRange, removeMarkedRange, useTimelineRange } from "./timeline-range";
import { useProject } from "./project";

describe("timeline In/Out", () => {
  it("is a range only when Out comes after In", () => {
    expect(markedRange({ in: 2, out: 5 })).toEqual([2, 5]);
    expect(markedRange({ in: 5, out: 2 })).toBeNull();
    expect(markedRange({ in: 2, out: null })).toBeNull();
    expect(markedRange({ in: null, out: 5 })).toBeNull();
  });
  it("marks and clears each end", () => {
    const r = useTimelineRange.getState();
    r.mark("in", 1);
    r.mark("out", 4);
    expect(markedRange(useTimelineRange.getState())).toEqual([1, 4]);
    useTimelineRange.getState().mark("out", null);
    expect(useTimelineRange.getState().out).toBeNull();
    useTimelineRange.getState().clear();
    expect(useTimelineRange.getState().in).toBeNull();
  });
  it("asks for a range before lifting", () => {
    const calls: unknown[] = [];
    useProject.setState({ session: { removeRange: (...a: unknown[]) => calls.push(a) } as never });
    expect(removeMarkedRange(false)).toBe(0);
    expect(calls).toHaveLength(0);
    expect(useProject.getState().notice).toMatch(/Mark an In/);
    useProject.setState({ session: null });
  });
});
