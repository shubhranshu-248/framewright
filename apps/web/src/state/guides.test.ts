import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { PHONE_COVER, clearOfPhoneUi, guideShapes, titleBox, titlesUnderPhoneUi, underPhoneUi } from "./guides";

const style = (over: Partial<TitleStyle>): TitleStyle => ({ text: "Hello", size: 60, color: "#ffffff", x: 500, y: 500, backdrop: false, ...over });

describe("guides", () => {
  it("draws safe frames, a thirds grid and phone covers", () => {
    expect(guideShapes("safe").filter((s) => s.type === "frame")).toHaveLength(2);
    expect(guideShapes("thirds")).toHaveLength(4);
    const phone = guideShapes("phone");
    expect(phone.filter((s) => s.type === "cover")).toHaveLength(4);
    expect(phone.find((s) => s.type === "frame")).toMatchObject({ x: PHONE_COVER.left, y: PHONE_COVER.top });
  });

  it("knows when a box sits under the app's buttons", () => {
    expect(underPhoneUi({ x: 0.2, y: 0.4, w: 0.5, h: 0.1 })).toBe(false);
    expect(underPhoneUi({ x: 0.2, y: 0.85, w: 0.5, h: 0.05 })).toBe(true);
    expect(underPhoneUi({ x: 0.7, y: 0.4, w: 0.25, h: 0.05 })).toBe(true);
    expect(underPhoneUi({ x: 0.2, y: 0.05, w: 0.5, h: 0.05 })).toBe(true);
  });

  it("sizes a title's box from its text and size", () => {
    const b = titleBox(style({ text: "Hi\nthere", size: 108 }), 1080, 1920);
    expect(b.h).toBeCloseTo((2 * 108 * (1920 / 1080) * 1.2) / 1920);
    expect(b.x + b.w / 2).toBeCloseTo(0.5);
  });

  it("moves a low caption up into the clear area and leaves a clear one alone", () => {
    const low = style({ y: 900 });
    const moved = clearOfPhoneUi(low, 1080, 1920);
    expect(moved).not.toBeNull();
    expect(moved!.x).toBe(500);
    expect(underPhoneUi(titleBox(moved!, 1080, 1920))).toBe(false);
    expect(moved!.y).toBeLessThan(800);
    expect(clearOfPhoneUi(style({ y: 500 }), 1080, 1920)).toBeNull();
  });

  it("keeps a left-aligned lower third's left edge inside the clear area", () => {
    const lower = style({ text: "Asha Rao", size: 60, align: "left", x: 30, y: 840 });
    const moved = clearOfPhoneUi(lower, 1080, 1920)!;
    expect(underPhoneUi(titleBox(moved, 1080, 1920))).toBe(false);
    expect(moved.x).toBeGreaterThanOrEqual(PHONE_COVER.left * 1000);
    expect(moved.align).toBe("left");
  });

  it("cannot fit a title wider than the clear area", () => {
    expect(clearOfPhoneUi(style({ text: "x".repeat(80), y: 900 }), 1080, 1920)).toBeNull();
  });

  it("lists covered titles on video tracks only", () => {
    const clip = (id: string, title: TitleStyle | null) => ({ id, title }) as never;
    const view = {
      width: 1080,
      height: 1920,
      tracks: [
        { kind: "video", clips: [clip("a", style({ y: 920 })), clip("b", style({ y: 500 })), clip("c", null)] },
        { kind: "audio", clips: [clip("d", style({ y: 950 }))] },
      ],
    } as never;
    const out = titlesUnderPhoneUi(view);
    expect(out.map((o) => o.clip)).toEqual(["a"]);
    expect(out[0]?.fix?.y).toBeLessThan(800);
  });
});
