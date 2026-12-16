import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AutoCaptionsDialog } from "./AutoCaptions";
import { useTimelineRange } from "../state/timeline-range";

afterEach(() => {
  cleanup();
  useTimelineRange.getState().clear();
});

describe("auto captions dialog", () => {
  it("keeps rendering when the timeline In and Out are both marked", () => {
    const { container } = render(<AutoCaptionsDialog />);
    act(() => {
      useTimelineRange.getState().mark("in", 1);
      useTimelineRange.getState().mark("out", 3);
    });
    act(() => useTimelineRange.getState().mark("out", 4));
    expect(container).toBeTruthy();
  });
});
