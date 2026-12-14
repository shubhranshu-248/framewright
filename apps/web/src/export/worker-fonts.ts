import sg400 from "@fontsource/space-grotesk/files/space-grotesk-latin-400-normal.woff2?url";
import sg400x from "@fontsource/space-grotesk/files/space-grotesk-latin-ext-400-normal.woff2?url";
import sg600 from "@fontsource/space-grotesk/files/space-grotesk-latin-600-normal.woff2?url";
import sg600x from "@fontsource/space-grotesk/files/space-grotesk-latin-ext-600-normal.woff2?url";
import jb400 from "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url";
import jb400x from "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-400-normal.woff2?url";

/**
 * A worker does not see the page's fonts, so titles drawn there would fall
 * back to a system face. Load the bundled title fonts into the worker before
 * the first frame; other faces (Devanagari, Georgia) come from the system as
 * they do on the page.
 */
const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";

export const WORKER_FONTS: { family: string; weight: string; url: string; range: string }[] = [
  { family: "Space Grotesk", weight: "400", url: sg400, range: LATIN },
  { family: "Space Grotesk", weight: "400", url: sg400x, range: LATIN_EXT },
  { family: "Space Grotesk", weight: "600", url: sg600, range: LATIN },
  { family: "Space Grotesk", weight: "600", url: sg600x, range: LATIN_EXT },
  { family: "JetBrains Mono", weight: "400", url: jb400, range: LATIN },
  { family: "JetBrains Mono", weight: "400", url: jb400x, range: LATIN_EXT },
];

/** Load the title fonts into this worker. A face that fails to load is skipped (the system face draws instead). */
export async function loadWorkerFonts(): Promise<void> {
  const fonts = (self as unknown as { fonts?: FontFaceSet }).fonts;
  if (!fonts || typeof FontFace === "undefined") return;
  await Promise.all(
    WORKER_FONTS.map(async (f) => {
      try {
        const face = new FontFace(f.family, `url(${f.url})`, { weight: f.weight, unicodeRange: f.range });
        fonts.add(await face.load());
      } catch {
        /* the system face draws instead */
      }
    }),
  );
}
