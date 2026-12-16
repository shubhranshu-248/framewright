import qrcode from "qrcode-generator";

/**
 * QR codes for links (a channel, a shop, a sign-up page), drawn as a white
 * card with dark squares and an optional line of text under the code, so a
 * phone can scan it off any video.
 */

/** Text a QR code can hold at the error correction used here (M), with room to spare. */
export const QR_MAX_CHARS = 1200;

/** The code's squares: `size`×`size`, true for dark. */
export function qrModules(text: string): boolean[][] {
  // UTF-8, so links and labels in any language survive (the library's own default keeps only the low byte).
  qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s));
  const q = qrcode(0, "M");
  q.addData(text, "Byte");
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** A square SVG card (viewBox 0 0 512 512): the code with a quiet zone, and `label` below it when given. */
export function qrCardSvg(text: string, label = "", dark = "#16181B"): string {
  const m = qrModules(text);
  const n = m.length;
  const pad = 28;
  const labelH = label ? 64 : 0;
  // Four modules of quiet zone around the code, as scanners expect.
  const cell = (512 - 2 * pad - labelH) / (n + 8);
  const size = cell * (n + 8);
  const ox = (512 - size) / 2 + cell * 4;
  const oy = pad + cell * 4;
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m[r]![c]) d += `M${(ox + c * cell).toFixed(2)} ${(oy + r * cell).toFixed(2)}h${cell.toFixed(2)}v${cell.toFixed(2)}h-${cell.toFixed(2)}z`;
    }
  }
  const caption = label
    ? `<text x="256" y="${(512 - pad - 18).toFixed(0)}" text-anchor="middle" font-family="Space Grotesk, system-ui, sans-serif" font-weight="700" font-size="40" fill="${dark}">${esc(label.slice(0, 28))}</text>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect x="8" y="8" width="496" height="496" rx="40" fill="#ffffff"/><path d="${d}" fill="${dark}" shape-rendering="crispEdges"/>${caption}</svg>`;
}

/** Where a square card sits in the bottom-right corner, as a clip transform for a `w`×`h` frame. */
export function cornerPlacement(w: number, h: number, scale = 320, margin = 0.04): { x: number; y: number; scale: number } {
  // A square picture fits the frame's height at scale 1000.
  const side = scale / 1000;
  const fw = (side * h) / w;
  return { x: Math.round((0.5 - fw / 2 - margin * (h / w)) * 1000), y: Math.round(-(0.5 - side / 2 - margin) * 1000), scale };
}
