/**
 * Stickers drawn by the app itself as vector shapes (no artwork licences),
 * turned into transparent PNG stills when added.
 */

export interface Sticker {
  id: string;
  name: string;
  /** SVG markup (512 x 512 view box) in the given colour. */
  svg: (color: string) => string;
}

export const STICKER_COLORS: readonly { id: string; name: string; hex: string }[] = [
  { id: "amber", name: "Amber", hex: "#F0A63A" },
  { id: "signal", name: "Blue", hex: "#5FB4D6" },
  { id: "paper", name: "White", hex: "#E6E8EB" },
  { id: "red", name: "Red", hex: "#E5484D" },
  { id: "green", name: "Green", hex: "#3DD68C" },
];

const OUTLINE = "#16181B";

const wrap = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${body}</svg>`;

/** Points of a star with `n` tips between radii `r1` and `r2`, centred. */
export function starPoints(n: number, r1: number, r2: number, cx = 256, cy = 256): string {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? r1 : r2;
    const a = (Math.PI * i) / n - Math.PI / 2;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(" ");
}

export const STICKERS: readonly Sticker[] = [
  {
    id: "arrow",
    name: "Arrow",
    svg: (c) =>
      wrap(
        `<path d="M70 400 C150 260 260 190 380 170" fill="none" stroke="${OUTLINE}" stroke-width="58" stroke-linecap="round"/>` +
          `<path d="M70 400 C150 260 260 190 380 170" fill="none" stroke="${c}" stroke-width="38" stroke-linecap="round"/>` +
          `<path d="M330 95 L460 160 L350 250 Z" fill="${c}" stroke="${OUTLINE}" stroke-width="12" stroke-linejoin="round"/>`,
      ),
  },
  {
    id: "ring",
    name: "Circle it",
    svg: (c) =>
      wrap(
        `<path d="M300 70 C430 90 480 210 430 320 C380 430 200 460 110 380 C30 300 60 150 170 95 C230 65 310 60 380 100" fill="none" stroke="${c}" stroke-width="26" stroke-linecap="round"/>`,
      ),
  },
  {
    id: "underline",
    name: "Underline",
    svg: (c) => wrap(`<path d="M40 300 C150 270 300 250 470 262 M90 345 C200 320 320 312 430 318" fill="none" stroke="${c}" stroke-width="22" stroke-linecap="round"/>`),
  },
  {
    id: "burst",
    name: "Burst",
    svg: (c) => wrap(`<polygon points="${starPoints(14, 240, 165)}" fill="${c}" stroke="${OUTLINE}" stroke-width="12" stroke-linejoin="round"/>`),
  },
  {
    id: "star",
    name: "Star",
    svg: (c) => wrap(`<polygon points="${starPoints(5, 230, 100, 256, 272)}" fill="${c}" stroke="${OUTLINE}" stroke-width="14" stroke-linejoin="round"/>`),
  },
  {
    id: "sparkle",
    name: "Sparkle",
    svg: (c) =>
      wrap(
        `<path d="M220 40 C235 170 260 195 390 210 C260 225 235 250 220 380 C205 250 180 225 50 210 C180 195 205 170 220 40 Z" fill="${c}"/>` +
          `<path d="M390 300 C396 360 408 372 468 378 C408 384 396 396 390 456 C384 396 372 384 312 378 C372 372 384 360 390 300 Z" fill="${c}"/>`,
      ),
  },
  {
    id: "bubble",
    name: "Speech bubble",
    svg: (c) =>
      wrap(
        `<path d="M96 70 H416 A60 60 0 0 1 476 130 V300 A60 60 0 0 1 416 360 H230 L130 450 L150 360 H96 A60 60 0 0 1 36 300 V130 A60 60 0 0 1 96 70 Z" fill="${c}" stroke="${OUTLINE}" stroke-width="14" stroke-linejoin="round"/>`,
      ),
  },
  {
    id: "check",
    name: "Tick",
    svg: (c) =>
      wrap(
        `<circle cx="256" cy="256" r="220" fill="${c}" stroke="${OUTLINE}" stroke-width="14"/>` +
          `<path d="M150 265 L225 340 L370 175" fill="none" stroke="${OUTLINE}" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/>`,
      ),
  },
  {
    id: "cross",
    name: "Cross",
    svg: (c) =>
      wrap(
        `<circle cx="256" cy="256" r="220" fill="${c}" stroke="${OUTLINE}" stroke-width="14"/>` +
          `<path d="M170 170 L342 342 M342 170 L170 342" fill="none" stroke="${OUTLINE}" stroke-width="44" stroke-linecap="round"/>`,
      ),
  },
  {
    id: "heart",
    name: "Heart",
    svg: (c) =>
      wrap(
        `<path d="M256 450 C90 330 40 250 40 170 C40 100 95 55 160 55 C205 55 238 80 256 115 C274 80 307 55 352 55 C417 55 472 100 472 170 C472 250 422 330 256 450 Z" fill="${c}" stroke="${OUTLINE}" stroke-width="14" stroke-linejoin="round"/>`,
      ),
  },
  {
    id: "alert",
    name: "Exclamation",
    svg: (c) =>
      wrap(
        `<path d="M256 40 L480 450 H32 Z" fill="${c}" stroke="${OUTLINE}" stroke-width="14" stroke-linejoin="round"/>` +
          `<path d="M256 170 V320" stroke="${OUTLINE}" stroke-width="44" stroke-linecap="round"/><circle cx="256" cy="390" r="26" fill="${OUTLINE}"/>`,
      ),
  },
  {
    id: "bolt",
    name: "Lightning",
    svg: (c) => wrap(`<path d="M300 30 L110 290 H240 L200 482 L400 210 H270 Z" fill="${c}" stroke="${OUTLINE}" stroke-width="14" stroke-linejoin="round"/>`),
  },
  {
    id: "fire",
    name: "Fire",
    svg: (c) =>
      wrap(
        `<path d="M256 480 C140 480 80 400 80 320 C80 230 150 190 170 110 C200 160 210 190 215 230 C250 170 270 110 250 32 C360 100 432 210 432 320 C432 410 370 480 256 480 Z" fill="${c}" stroke="${OUTLINE}" stroke-width="14" stroke-linejoin="round"/>` +
          `<path d="M256 452 C200 452 172 412 172 368 C172 320 210 296 222 250 C250 290 262 300 268 330 C290 306 300 282 296 250 C330 288 340 330 340 370 C340 415 310 452 256 452 Z" fill="#FFF3C4" stroke="${OUTLINE}" stroke-width="10" stroke-linejoin="round"/>`,
      ),
  },
  {
    id: "crown",
    name: "Crown",
    svg: (c) =>
      wrap(
        `<path d="M60 390 L40 140 L160 250 L256 90 L352 250 L472 140 L452 390 Z" fill="${c}" stroke="${OUTLINE}" stroke-width="14" stroke-linejoin="round"/>` +
          `<rect x="60" y="390" width="392" height="56" rx="10" fill="${c}" stroke="${OUTLINE}" stroke-width="14"/>` +
          `<circle cx="40" cy="140" r="22" fill="${c}" stroke="${OUTLINE}" stroke-width="10"/><circle cx="256" cy="90" r="22" fill="${c}" stroke="${OUTLINE}" stroke-width="10"/><circle cx="472" cy="140" r="22" fill="${c}" stroke="${OUTLINE}" stroke-width="10"/>`,
      ),
  },
  {
    id: "question",
    name: "Question mark",
    svg: (c) =>
      wrap(
        `<circle cx="256" cy="256" r="220" fill="${c}" stroke="${OUTLINE}" stroke-width="14"/>` +
          `<path d="M180 200 C180 140 225 110 260 110 C305 110 340 140 340 185 C340 240 262 245 262 305" fill="none" stroke="${OUTLINE}" stroke-width="42" stroke-linecap="round"/><circle cx="262" cy="385" r="26" fill="${OUTLINE}"/>`,
      ),
  },
  {
    id: "smile",
    name: "Smiley",
    svg: (c) =>
      wrap(
        `<circle cx="256" cy="256" r="220" fill="${c}" stroke="${OUTLINE}" stroke-width="14"/>` +
          `<ellipse cx="185" cy="200" rx="26" ry="38" fill="${OUTLINE}"/><ellipse cx="327" cy="200" rx="26" ry="38" fill="${OUTLINE}"/>` +
          `<path d="M140 300 C180 390 332 390 372 300" fill="none" stroke="${OUTLINE}" stroke-width="30" stroke-linecap="round"/>`,
      ),
  },
  {
    id: "music",
    name: "Music note",
    svg: (c) =>
      wrap(
        `<path d="M200 380 V110 L430 60 V330" fill="none" stroke="${OUTLINE}" stroke-width="30" stroke-linejoin="round"/>` +
          `<ellipse cx="150" cy="390" rx="70" ry="52" fill="${c}" stroke="${OUTLINE}" stroke-width="14"/><ellipse cx="380" cy="340" rx="70" ry="52" fill="${c}" stroke="${OUTLINE}" stroke-width="14"/>` +
          `<path d="M200 110 L430 60 V120 L200 170 Z" fill="${c}" stroke="${OUTLINE}" stroke-width="14" stroke-linejoin="round"/>`,
      ),
  },
  {
    id: "like",
    name: "Thumbs up",
    svg: (c) =>
      wrap(
        `<rect x="50" y="230" width="90" height="220" rx="14" fill="${c}" stroke="${OUTLINE}" stroke-width="14"/>` +
          `<path d="M160 240 L250 70 C290 70 305 100 295 140 L280 200 H430 C460 200 478 228 470 258 L430 420 C424 444 405 455 382 455 H160 Z" fill="${c}" stroke="${OUTLINE}" stroke-width="14" stroke-linejoin="round"/>`,
      ),
  },
];

/** A sticker as a transparent PNG, `size` pixels square. */
export async function stickerPng(svg: string, size = 1024): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image(size, size);
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("no 2D canvas");
    g.drawImage(img, 0, 0, size, size);
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("could not make the PNG"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}
