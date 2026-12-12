import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { LETTER_SECS, animateTitle, letters } from "./title-anim";
import { shadowOf } from "./title";
import { cleanLook, lookOf } from "../state/brand-kit";

const style = (o: Partial<TitleStyle> = {}): TitleStyle => ({ text: "Hi you", size: 96, color: "#ffffff", x: 500, y: 500, backdrop: false, animation: "letters", ...o });

describe("letter-by-letter titles and text looks", () => {
  it("counts letters as readers do, Devanagari clusters included", () => {
    expect(letters("Hi you")).toHaveLength(6);
    expect(letters("नमस्ते")).toHaveLength(3);
  });

  it("staggers letters in, then draws the plain title once they are all in", () => {
    const s = style();
    const a = animateTitle(s, undefined, 0.05, 2, 3);
    expect(a.style.lettersAt).toEqual({ t: 0.05, stagger: 0.06 });
    expect(a.opacity).toBe(1);
    const done = animateTitle(s, undefined, 5 * 0.06 + LETTER_SECS + 0.01, 2, 3);
    expect(done.style).toBe(s);
    // Short titles squeeze the stagger to half the clip.
    expect(animateTitle(style({ text: "abcdefghij" }), undefined, 0, 1, 0.4).style.lettersAt?.stagger).toBeCloseTo(0.02);
    // Fades off at the end like the other animations.
    expect(animateTitle(s, undefined, 2, 0, 3).opacity).toBe(0);
  });

  it("keeps the original soft shadow for older titles", () => {
    expect(shadowOf(style())).toBe(60);
    expect(shadowOf(style({ shadow: 0 }))).toBe(0);
  });

  it("brand kit keeps gradient, outline colour, shadow and letters", () => {
    const look = lookOf(style({ color2: "#F0A63A", outlineColor: "#5fb4d6", shadow: 30, lettersAt: { t: 1, stagger: 0.1 } }));
    expect("lettersAt" in look).toBe(false);
    const clean = cleanLook({ ...look, color2: "#F0A63A" })!;
    expect([clean.color2, clean.outlineColor, clean.shadow, clean.animation]).toEqual(["#f0a63a", "#5fb4d6", 30, "letters"]);
    expect(cleanLook({ ...look, color2: "red", outlineColor: "#12", shadow: 400 })).toMatchObject({ shadow: 100 });
    expect(cleanLook({ ...look, color2: "red" })!.color2).toBeUndefined();
  });
});
