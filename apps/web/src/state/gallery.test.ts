import { beforeEach, describe, expect, it } from "vitest";
import { NEUTRAL_GRADE, NO_EFFECTS, type ClipView, type Look } from "@framewright/engine-wasm";
import { MAX_STILLS, lookForProject, lookOf, nextName, useGallery, withStill, type Still } from "./gallery";

const clip = (extra: Partial<ClipView> = {}): ClipView =>
  ({ id: "c1", media: "m", start: 0, sourceIn: 0, duration: 1, opacity: 1000, blend: "normal", volumeMb: 0, fadeIn: 0, fadeOut: 0, dissolve: 0, ...extra }) as ClipView;

const still = (id: string, name = id, look?: Look): Still => ({ id, name, image: "data:image/jpeg;base64,AA", look: look ?? lookOf(clip()), at: 1 });

describe("stills gallery", () => {
  beforeEach(() => {
    localStorage.clear();
    useGallery.setState({ stills: [], wipe: null });
  });

  it("takes a clip's whole look, with defaults for what was never set", () => {
    const plain = lookOf(clip());
    expect(plain.grade).toEqual(NEUTRAL_GRADE);
    expect(plain.effects).toEqual(NO_EFFECTS);
    expect(plain.curves.master).toEqual([]);
    expect(plain.qualifier).toBeNull();
    expect(plain.lut).toBe("");
    const graded = lookOf(clip({ grade: { ...NEUTRAL_GRADE, saturation: 1400 }, lut: "L1", lutMix: 600, effects: { ...NO_EFFECTS, grain: 200 } }));
    expect(graded.grade.saturation).toBe(1400);
    expect(graded.lut).toBe("L1");
    expect(graded.lutMix).toBe(600);
    expect(graded.effects.grain).toBe(200);
  });

  it("leaves out a LUT the project does not have", () => {
    const look = lookOf(clip({ lut: "L1", lutMix: 500 }));
    expect(lookForProject(look, ["L1"])).toEqual({ look, lostLut: false });
    const r = lookForProject(look, ["L2"]);
    expect(r.lostLut).toBe(true);
    expect(r.look.lut).toBe("");
    expect(lookForProject(lookOf(clip()), []).lostLut).toBe(false);
  });

  it("numbers stills one past the highest", () => {
    expect(nextName([])).toBe("Still 1");
    expect(nextName([still("a", "Still 2"), still("b", "Sunset"), still("c", "Still 7")])).toBe("Still 8");
  });

  it("keeps the newest stills first and caps the list", () => {
    let list: Still[] = [];
    for (let i = 0; i < MAX_STILLS + 5; i++) list = withStill(list, still(`s${i}`));
    expect(list).toHaveLength(MAX_STILLS);
    expect(list[0]!.id).toBe(`s${MAX_STILLS + 4}`);
  });

  it("saves, renames and deletes, and clears the wipe with its still", () => {
    const g = useGallery.getState();
    g.add(still("a", "Still 1"));
    g.add(still("b", "Still 2"));
    g.rename("a", "  Warm dusk  ");
    g.rename("b", "   ");
    g.setWipe({ id: "a", at: 1.7 });
    expect(useGallery.getState().wipe).toEqual({ id: "a", at: 1 });
    expect(useGallery.getState().stills.map((s) => s.name)).toEqual(["Still 2", "Warm dusk"]);
    const saved = JSON.parse(localStorage.getItem("fw.gallery")!) as Still[];
    expect(saved.map((s) => s.name)).toEqual(["Still 2", "Warm dusk"]);
    useGallery.getState().remove("a");
    expect(useGallery.getState().wipe).toBeNull();
    expect(useGallery.getState().stills.map((s) => s.id)).toEqual(["b"]);
  });
});
