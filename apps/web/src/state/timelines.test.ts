import { describe, expect, it } from "vitest";
import type { ProjectView } from "@framewright/engine-wasm";
import { currentTimeline, nextTimelineName, timelinesOf } from "./timelines";

const seq = (id: string, name: string, timeline: boolean) => ({ id, name, media: `m${id}`, tracks: [], ...(timeline ? { timeline } : {}) });
const view = { sequences: [seq("s1", "Intro", false), seq("s2", "Timeline 2", true), seq("s3", "Teaser", true)] } as unknown as ProjectView;

describe("timelines", () => {
  it("lists only the timelines of their own, not compound clips", () => {
    expect(timelinesOf(view).map((t) => t.name)).toEqual(["Timeline 2", "Teaser"]);
  });
  it("names the next one after the main timeline and the ones taken", () => {
    expect(nextTimelineName({ sequences: [] } as unknown as ProjectView)).toBe("Timeline 2");
    expect(nextTimelineName(view)).toBe("Timeline 4");
  });
  it("knows which timeline is shown, also with a compound open inside it", () => {
    expect(currentTimeline(view)).toBeNull();
    expect(currentTimeline({ ...view, focus: { id: "s3", name: "Teaser", media: "ms3", path: [{ id: "s3", name: "Teaser" }] } })).toBe("s3");
    expect(currentTimeline({ ...view, focus: { id: "s1", name: "Intro", media: "ms1", path: [{ id: "s3", name: "Teaser" }, { id: "s1", name: "Intro" }] } })).toBe("s3");
    expect(currentTimeline({ ...view, focus: { id: "s1", name: "Intro", media: "ms1", path: [{ id: "s1", name: "Intro" }] } })).toBeNull();
  });
});
