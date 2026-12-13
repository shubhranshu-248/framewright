/**
 * Caption translation models (ADR-014): OPUS-MT, one small Marian model per
 * language pair from the University of Helsinki, exported to ONNX. Weights
 * are CC-BY 4.0 (credit: Helsinki-NLP, OPUS-MT), the runtime is ONNX Runtime
 * Web through transformers.js. Each pair downloads on first use into OPFS
 * models/opus-mt-<from>-<to>/ and can be deleted in Storage (section 9).
 * A pair without its own model goes through English (two models).
 */

export const MT_LICENCE = "CC-BY-4.0 (Helsinki-NLP OPUS-MT)";

/** Rough download for one pair at 8-bit (encoder plus merged decoder). */
export const MT_PAIR_BYTES = 110_000_000;

export const MT_LANGUAGES: readonly { code: string; name: string }[] = [
  { code: "en", name: "English" },
  { code: "ar", name: "Arabic" },
  { code: "zh", name: "Chinese" },
  { code: "cs", name: "Czech" },
  { code: "da", name: "Danish" },
  { code: "nl", name: "Dutch" },
  { code: "fi", name: "Finnish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "hi", name: "Hindi" },
  { code: "id", name: "Indonesian" },
  { code: "it", name: "Italian" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "pl", name: "Polish" },
  { code: "ro", name: "Romanian" },
  { code: "ru", name: "Russian" },
  { code: "es", name: "Spanish" },
  { code: "sv", name: "Swedish" },
  { code: "th", name: "Thai" },
  { code: "tr", name: "Turkish" },
  { code: "uk", name: "Ukrainian" },
  { code: "vi", name: "Vietnamese" },
];

/** Pairs with their own model, as published under Xenova/opus-mt-<from>-<to>. */
const PAIRS = new Set([
  ...["ar", "da", "de", "es", "fi", "fr", "hi", "it", "nl", "ro", "ru", "sv", "uk", "vi", "zh"].map((t) => `en-${t}`),
  ...["ar", "cs", "da", "de", "es", "fi", "fr", "hi", "id", "it", "ja", "ko", "nl", "pl", "ru", "sv", "th", "tr", "uk", "vi", "zh"].map((f) => `${f}-en`),
  "fr-de",
  "es-de",
  "es-fr",
  "it-es",
  "it-fr",
  "nl-fr",
  "ro-fr",
  "ru-es",
  "ru-fr",
  "ru-uk",
  "uk-ru",
]);

export function mtLanguageName(code: string): string {
  return MT_LANGUAGES.find((l) => l.code === code)?.name ?? code;
}

export interface MtStep {
  from: string;
  to: string;
  /** Hugging Face repository. */
  repo: string;
  /** OPFS folder under models/. */
  dir: string;
}

function step(from: string, to: string): MtStep {
  const dir = `opus-mt-${from}-${to}`;
  return { from, to, repo: `Xenova/${dir}`, dir };
}

/** The models to run, in order, to go from one language to another; null when no route exists. */
export function mtRoute(from: string, to: string): MtStep[] | null {
  if (from === to) return null;
  if (PAIRS.has(`${from}-${to}`)) return [step(from, to)];
  if (PAIRS.has(`${from}-en`) && PAIRS.has(`en-${to}`)) return [step(from, "en"), step("en", to)];
  return null;
}

/** Languages a text in `from` can be translated into. */
export function mtTargets(from: string): string[] {
  return MT_LANGUAGES.map((l) => l.code).filter((c) => mtRoute(from, c) !== null);
}
