declare module "misaki-js" {
  /** English text to Kokoro phonemes; data files read through `json` and `binary` (misaki-js 0.2.0). */
  export function createEnglishG2P(files: { json: (name: string) => Promise<unknown>; binary: (name: string) => Promise<ArrayBuffer> }): (accent: "us" | "gb") => Promise<(text: string) => string>;
}
