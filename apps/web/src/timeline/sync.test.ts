import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, type ProjectView } from "@framewright/engine-wasm";
import { syncOffset, syncText } from "./sync";

const F = S / 30;
const mk = (clips: Record<string, unknown>[][]) => ({ fpsNum: 30, fpsDen: 1, tracks: clips.map((c, i) => ({ id: `T${i}`, clips: c })) }) as unknown as ProjectView;
const v = (over: Record<string, unknown> = {}) => ({ id: "v", media: "cam", link: "L", start: 2 * S, sourceIn: 0, duration: 5 * S, ...over });
const a = (over: Record<string, unknown> = {}) => ({ id: "a", media: "cam", link: "L", start: 2 * S, sourceIn: 0, duration: 5 * S, ...over });

describe("sync of linked clips", () => {
  it("is in sync when picture and sound line up, even after a trim", () => {
    expect(syncOffset(mk([[v()], [a({ start: 3 * S, sourceIn: S })]]), "a")).toBe(0);
  });

  it("says how far a clip has slid from its partner", () => {
    const view = mk([[v()], [a({ start: 2 * S + 12 * F })]]);
    expect(syncOffset(view, "a")).toBe(-12 * F);
    expect(syncText(view, syncOffset(view, "a")!)).toBe("+12f");
    expect(syncText(view, syncOffset(view, "v")!)).toBe("-12f");
    const slipped = mk([[v()], [a({ sourceIn: 3 * F })]]);
    expect(syncText(slipped, syncOffset(slipped, "a")!)).toBe("-3f");
  });

  it("has nothing to say without a linked partner of the same file and speed", () => {
    expect(syncOffset(mk([[v()], [a({ link: undefined })]]), "a")).toBeNull();
    expect(syncOffset(mk([[v()], [a({ media: "other" })]]), "a")).toBeNull();
    expect(syncOffset(mk([[v()], [a({ speed: 2000 })]]), "a")).toBeNull();
  });
});

describe("sync offsets for drawing", () => {
  it("lists only linked clips that slid", async () => {
    const { syncOffsets } = await import("./sync");
    const view = mk([[v()], [a({ start: 2 * S + 12 * F }), { id: "x", media: "cam", start: 9 * S, sourceIn: 0, duration: S }]]);
    expect([...syncOffsets(view)]).toEqual([
      ["v", 12 * F],
      ["a", -12 * F],
    ]);
    expect(syncOffsets(mk([[v()], [a()]])).size).toBe(0);
  });
});
