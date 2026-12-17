import { describe, expect, it } from "vitest";
import { dbText, gainNotice, gainPlan } from "./clip-gain";

describe("clip gain keys", () => {
  it("raises and lowers each clip from its own level", () => {
    const plan = gainPlan([{ id: "a", volumeMb: 0 }, { id: "b", volumeMb: -600 }], 1);
    expect(plan.items).toEqual([{ clip: "a", mb: 100 }, { clip: "b", mb: -500 }]);
    expect(gainPlan([{ id: "a", volumeMb: 0 }], -3).items).toEqual([{ clip: "a", mb: -300 }]);
  });

  it("stops at +12 dB and -60 dB", () => {
    expect(gainPlan([{ id: "a", volumeMb: 1150 }], 1).items).toEqual([{ clip: "a", mb: 1200 }]);
    const top = gainPlan([{ id: "a", volumeMb: 1200 }], 1);
    expect(top.items).toEqual([]);
    expect(top.atLimit).toBe(1);
    expect(gainPlan([{ id: "a", volumeMb: -5950 }], -1).items).toEqual([{ clip: "a", mb: -6000 }]);
  });

  it("leaves clips with volume keyframes alone", () => {
    const plan = gainPlan([{ id: "a", volumeMb: 0, volumeKeys: [{ at: 0, value: 0 }] }, { id: "b" } as never], 1);
    expect(plan.keyed).toBe(1);
    expect(plan.items).toEqual([{ clip: "b", mb: 100 }]);
  });

  it("says the new level, or how far clips moved", () => {
    expect(dbText(300)).toBe("+3 dB");
    expect(dbText(-150)).toBe("-1.5 dB");
    expect(dbText(0)).toBe("0 dB");
    expect(gainNotice(gainPlan([{ id: "a", volumeMb: 200 }], 1), 1)).toBe("Raised the clip to +3 dB");
    expect(gainNotice(gainPlan([{ id: "a", volumeMb: 0 }, { id: "b", volumeMb: -600 }], -1), -1)).toBe("Lowered 2 clips by 1 dB");
    expect(gainNotice(gainPlan([{ id: "a", volumeMb: 1200 }], 1), 1)).toBe("Already at the loudest, +12 dB");
    expect(gainNotice(gainPlan([{ id: "a", volumeMb: 0, volumeKeys: [{ at: 0, value: 0 }] }], 1), 1)).toMatch(/keyframes/);
  });
});
