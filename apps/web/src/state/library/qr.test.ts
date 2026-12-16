import { describe, expect, it } from "vitest";
import { cornerPlacement, qrCardSvg, qrModules } from "./qr";

/** The 7×7 finder square: dark ring, light ring, dark 3×3 centre. */
function finderAt(m: boolean[][], r0: number, c0: number): boolean {
  for (let r = 0; r < 7; r++)
    for (let c = 0; c < 7; c++) {
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      if (m[r0 + r]![c0 + c] !== (ring !== 2)) return false;
    }
  return true;
}

describe("QR codes", () => {
  it("makes a valid-shaped code with the three finder squares", () => {
    const m = qrModules("https://youtube.com/@framewright");
    const n = m.length;
    expect((n - 17) % 4).toBe(0);
    expect(finderAt(m, 0, 0)).toBe(true);
    expect(finderAt(m, 0, n - 7)).toBe(true);
    expect(finderAt(m, n - 7, 0)).toBe(true);
  });

  it("grows with longer text and handles non-English text", () => {
    expect(qrModules("x".repeat(300)).length).toBeGreaterThan(qrModules("hi").length);
    expect(() => qrModules("नमस्ते https://example.com/é")).not.toThrow();
  });

  it("draws a card with the label escaped", () => {
    const svg = qrCardSvg("https://a.b", "Scan <me> & go");
    expect(svg).toContain("<svg");
    expect(svg).toContain("Scan &#60;me&#62; &#38; go");
    expect(svg).not.toContain("<me>");
    expect(qrCardSvg("https://a.b")).not.toContain("<text");
  });

  it("sits in the bottom-right corner inside the frame", () => {
    const p = cornerPlacement(1920, 1080);
    const side = p.scale / 1000;
    const halfW = (side * 1080) / 1920 / 2;
    expect(p.x / 1000 + halfW).toBeLessThan(0.5);
    expect(p.x / 1000 + halfW).toBeGreaterThan(0.45);
    expect(-p.y / 1000 + side / 2).toBeLessThan(0.5);
    expect(p.y).toBeLessThan(0);
  });
});
