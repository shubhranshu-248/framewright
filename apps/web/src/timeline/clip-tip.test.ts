import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { clipTip, lengthText } from "./clip-tip";

const base = { id: "a", media: "m", start: 4 * S, sourceIn: 2 * S, duration: 20 * S, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0 } as ClipView;
const view = { name: "t", fpsNum: 25, fpsDen: 1, width: 1920, height: 1080, sampleRate: 48000, media: [], tracks: [] } as ProjectView;

describe("clip tooltip", () => {
  it("says the name, place, length and where in the file", () => {
    expect(clipTip(view, base, "cam.mp4")).toEqual(["cam.mp4", "00:00:04:00 to 00:00:24:00 · 20 s", "from 00:00:02:00 in the file"]);
    expect(clipTip(view, { ...base, name: "Interview A" }, "cam.mp4").slice(0, 2)).toEqual(["Interview A", "cam.mp4"]);
  });
  it("mentions speed, backwards, freeze, sound and switched off", () => {
    expect(clipTip(view, { ...base, speed: 500, reversed: true, disabled: true }, "cam.mp4")[2]).toBe("from 00:00:02:00 in the file · 50% speed · backwards · switched off");
    expect(clipTip(view, { ...base, freeze: true, silent: true }, "cam.mp4")[2]).toBe("freeze frame · sound off");
    expect(clipTip(view, { ...base, sourceIn: 0 }, "cam.mp4")).toHaveLength(2);
  });
  it("names titles and adjustment layers", () => {
    const title = { ...base, media: "", title: { text: "Hello there", size: 60, color: "#ffffff", x: 500, y: 500, backdrop: false } };
    expect(clipTip(view, title, undefined)).toEqual(["Hello there", "00:00:04:00 to 00:00:24:00 · 20 s"]);
    expect(clipTip(view, { ...base, media: "", adjustment: true }, undefined)[0]).toBe("Adjustment layer");
  });
  it("writes lengths simply", () => {
    expect(lengthText(4)).toBe("4 s");
    expect(lengthText(2.25)).toBe("2.3 s");
    expect(lengthText(65)).toBe("1 min 5 s");
    expect(lengthText(120)).toBe("2 min");
    expect(lengthText(3720)).toBe("1 h 2 min");
  });
});
