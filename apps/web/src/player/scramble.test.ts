import { describe, expect, it } from "vitest";
import type { TitleStyle } from "@framewright/engine-wasm";
import { animateTitle, SCRAMBLE_LEAD, scrambleText } from "./title-anim";

describe("decode title animation", () => {
  it("starts scrambled and ends on the real text", () => {
    const s = scrambleText("HELLO WORLD", 0.05, 4);
    expect(s).toHaveLength(11);
    expect(s[5]).toBe(" ");
    expect(s).not.toBe("HELLO WORLD");
    expect(scrambleText("HELLO WORLD", 3, 4)).toBe("HELLO WORLD");
  });
  it("locks letters in from the left", () => {
    const s = scrambleText("ABCDEFGHIJ", SCRAMBLE_LEAD + 0.04 * 4 + 0.001, 4);
    expect(s.slice(0, 4)).toBe("ABCD");
  });
  it("keeps changing while scrambled", () => {
    expect(scrambleText("ABCDEFGHIJ", 0.1, 4)).not.toBe(scrambleText("ABCDEFGHIJ", 0.2, 4));
  });
  it("finishes on short clips too", () => {
    expect(scrambleText("A long headline here", 0.6, 1)).toBe("A long headline here");
  });
  it("is wired into animateTitle", () => {
    const style: TitleStyle = { text: "Breaking", size: 96, color: "#fff", x: 500, y: 500, backdrop: false, animation: "scramble" };
    expect(animateTitle(style, undefined, 0.1, 3, 4).style.text).not.toBe("Breaking");
    expect(animateTitle(style, undefined, 2.5, 1, 4).style.text).toBe("Breaking");
  });
});
