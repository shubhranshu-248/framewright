import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND as S, ProjectSession, factoryFrom } from "@framewright/engine-wasm";
import { cards, moveCard, planStoryboard, storyboardTrack } from "./storyboard";

const wasm = createRequire(import.meta.url)("../../../../packages/engine-wasm/pkg-node/fw_wasm.js");
const factory = factoryFrom(wasm.Project);

function project() {
  const s = ProjectSession.create(factory);
  const m = s.addMedia({ name: "talk.mp4", fingerprint: "fp", duration: 30 * S, hasVideo: true, hasAudio: true });
  const v1 = s.addTrack("video", "V1");
  const a = s.insertClip(v1, m, 0, 0, 2 * S);
  const b = s.insertClip(v1, m, 2 * S, 5 * S, 3 * S);
  const c = s.insertClip(v1, m, 6 * S, 10 * S, 1 * S); // 1 s gap before c
  return { s, v1, a, b, c };
}

describe("storyboard", () => {
  it("moves a card", () => {
    expect(moveCard(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveCard(["a", "b", "c"], 0, 9)).toEqual(["b", "c", "a"]);
    expect(moveCard(["a", "b", "c"], 5, 0)).toEqual(["a", "b", "c"]);
  });

  it("picks the track with the most clips unless one is asked for", () => {
    const { s, v1 } = project();
    const v2 = s.addTrack("video", "V2");
    expect(storyboardTrack(s.view(), null)?.id).toBe(v1);
    expect(storyboardTrack(s.view(), v2)?.id).toBe(v1); // empty: falls back
  });

  it("lays the new order back to back and closes gaps", () => {
    const { s, v1, a, b, c } = project();
    const plan = planStoryboard(s.view(), v1, [c, a, b])!;
    expect(plan).toEqual([
      { clip: c, start: 0, duration: 1 * S },
      { clip: a, start: 1 * S, duration: 2 * S },
      { clip: b, start: 3 * S, duration: 3 * S },
    ]);
    s.retimeClips(plan, "Reorder clips");
    const t = s.view().tracks.find((x) => x.id === v1)!;
    expect(cards(t).map((x) => [x.id, x.sourceIn])).toEqual([
      [c, 10 * S],
      [a, 0],
      [b, 5 * S],
    ]);
    s.undo();
    expect(cards(s.view().tracks.find((x) => x.id === v1)!).map((x) => x.id)).toEqual([a, b, c]);
  });

  it("takes titles that sit over a clip along with it", () => {
    const { s, v1, a, b } = project();
    const title = s.addTitle("Hello", 2.5 * S, 1 * S); // over b
    const across = s.addTitle("Across", 1 * S, 2 * S); // spans a and b: stays
    const plan = planStoryboard(s.view(), v1, [b, a, cards(s.view().tracks.find((x) => x.id === v1)!)[2]!.id])!;
    expect(plan.find((p) => p.clip === title)).toEqual({ clip: title, start: 0.5 * S, duration: 1 * S });
    expect(plan.some((p) => p.clip === across)).toBe(false);
  });

  it("refuses an order that is not the track's clips", () => {
    const { s, v1, a, b } = project();
    expect(planStoryboard(s.view(), v1, [a, b])).toBeNull();
    expect(planStoryboard(s.view(), v1, [a, a, b])).toBeNull();
    expect(planStoryboard(s.view(), "nope", [a])).toBeNull();
  });
});
