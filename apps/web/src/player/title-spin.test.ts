import { describe, expect, it } from "vitest";
import { IDENTITY_TRANSFORM, type TitleStyle } from "@framewright/engine-wasm";
import { animateTitle, FLICKER_SECS, flickerOn } from "./title-anim";

const style = (animation: TitleStyle["animation"]): TitleStyle => ({ text: "Sale", size: 96, color: "#fff", x: 500, y: 500, backdrop: false, animation });

describe("spin, zoom and flicker title animations", () => {
  it("spin turns a full circle while growing in, then rests", () => {
    const early = animateTitle(style("spin"), IDENTITY_TRANSFORM, 0.02, 3, 4).transform!;
    expect(early.rotation).toBeLessThan(-3000);
    expect(early.scale).toBeLessThan(400);
    const done = animateTitle(style("spin"), IDENTITY_TRANSFORM, 2, 2, 4).transform!;
    expect(done.rotation).toBe(0);
    expect(done.scale).toBe(IDENTITY_TRANSFORM.scale);
  });
  it("zoom starts big and settles", () => {
    expect(animateTitle(style("zoom"), IDENTITY_TRANSFORM, 0, 3, 4).transform!.scale).toBe(2500);
    expect(animateTitle(style("zoom"), IDENTITY_TRANSFORM, 2, 2, 4).transform!.scale).toBe(1000);
  });
  it("flicker stutters, then stays lit", () => {
    const states = Array.from({ length: 20 }, (_, i) => flickerOn((i / 20) * FLICKER_SECS));
    expect(states).toContain(true);
    expect(states).toContain(false);
    expect(flickerOn(FLICKER_SECS)).toBe(true);
    expect(animateTitle(style("flicker"), undefined, 1.5, 2, 4).opacity).toBe(1);
  });
});
