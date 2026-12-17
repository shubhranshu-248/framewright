import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { pictureGaps, preflight } from "./preflight";

const clip = (id: string, start: number, duration: number, more: Record<string, unknown> = {}) => ({ id, start: start * S, duration: duration * S, sourceIn: 0, media: "m1", ...more });

function view(tracks: unknown[], markers: unknown[] = []): ProjectView {
  return { fpsNum: 30, fpsDen: 1, tracks, markers, media: [{ id: "m1", name: "cam.mp4", fingerprint: "fp1" }, { id: "m2", name: "drone.mp4", fingerprint: "fp2" }] } as unknown as ProjectView;
}

describe("preflight", () => {
  it("finds black gaps on the shown video tracks", () => {
    const v = view([
      { id: "v1", kind: "video", clips: [clip("a", 0, 2), clip("b", 3, 2)] },
      { id: "v2", kind: "video", clips: [clip("c", 2.5, 1)] },
      { id: "v3", kind: "video", hidden: true, clips: [clip("d", 2, 1)] },
      { id: "v4", kind: "video", clips: [clip("adj", 5, 2, { adjustment: true })] },
    ]);
    const g = pictureGaps(v, 0, 7 * S).map(([s, e]) => [s / S, e / S]);
    expect(g).toEqual([
      [2, 2.5],
      [5, 7],
    ]);
    // No video at all (a podcast): no gaps.
    expect(pictureGaps(view([{ id: "a1", kind: "audio", clips: [clip("x", 0, 5)] }]), 0, 5 * S)).toEqual([]);
  });
  it("flags flash frames left over from trims", () => {
    const v = view([{ id: "v1", name: "V1", kind: "video", clips: [clip("a", 0, 2), clip("sl", 2, 2 / 30), clip("b", 2 + 2 / 30, 2), clip("ok", 4.1, 3 / 30)] }]);
    const flash = preflight(v, 0, 5, new Set(["fp1"]), new Set()).filter((i) => i.kind === "flash");
    expect(flash).toHaveLength(1);
    expect(flash[0]!.at).toBeCloseTo(2);
    expect(flash[0]!.text).toBe('Flash frame: a 2-frame sliver of "cam.mp4" on V1, likely left over from a trim');
  });
  it("lists offline media once, clips switched off, sync and open notes, in time order", () => {
    const v = view(
      [
        { id: "v1", kind: "video", clips: [clip("a", 0, 4, { link: "L" }), clip("b", 4, 2, { media: "m2" }), clip("c", 6, 2, { media: "m2", disabled: true })] },
        { id: "a1", kind: "audio", clips: [clip("s", 0.5, 4, { link: "L" })] },
      ],
      [{ id: "k", at: 5 * S, name: "Fix", note: "logo", done: false }, { id: "k2", at: 1 * S, name: "ok", note: "fine", done: true }],
    );
    const issues = preflight(v, 0, 8, new Set(["fp1"]), new Set(["fp2"]));
    expect(issues.map((i) => i.kind)).toEqual(["sync", "offline", "notes", "gap", "off"]);
    expect(issues[0]!.text).toContain("+15f");
    expect(issues[1]!.text).toContain("small proxy");
    expect(issues[4]!.text).toBe("1 clip is switched off and will be left out");
    // Outside the export range nothing counts.
    expect(preflight(v, 0, 0.4, new Set(["fp1"]), new Set())).toEqual([]);
  });
  it("says a gap shorter than a second in frames", () => {
    const v = view([{ id: "v1", kind: "video", clips: [clip("a", 0, 1), clip("b", 1.1, 1)] }]);
    expect(preflight(v, 0, 2.1, new Set(["fp1"]), new Set())[0]!.text).toBe("Black for 3 frames: no picture on any shown video track");
  });
});
