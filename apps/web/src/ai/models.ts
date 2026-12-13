/**
 * Speech-to-text models (ADR-011). Each one is a Whisper checkpoint exported
 * to ONNX with word timestamps, downloaded from the Hugging Face hub on first
 * use and kept in OPFS (models/<dir>/) until deleted in Storage. Weights are
 * MIT (OpenAI Whisper); the runtime is ONNX Runtime Web (MIT) driven by
 * transformers.js (Apache-2.0). Nothing ships inside the app bundle (section 9).
 */

export type AsrDevice = "webgpu" | "wasm";

export type AsrModelId = "fast" | "balanced" | "best";

export interface AsrModel {
  id: AsrModelId;
  /** Shown in the picker. */
  label: string;
  /** One line on what it is good for. */
  hint: string;
  /** Hugging Face repository. */
  repo: string;
  /** OPFS folder under models/. */
  dir: string;
  licence: string;
  /** Weights per device: file precision and total download in bytes. */
  files: Partial<Record<AsrDevice, { dtype: Record<string, string>; bytes: number }>>;
  /** Whisper can translate speech into English captions. */
  translates: boolean;
}

export const ASR_MODELS: readonly AsrModel[] = [
  {
    id: "fast",
    label: "Fast",
    hint: "Whisper base: quick drafts, clear speech",
    repo: "onnx-community/whisper-base_timestamped",
    dir: "whisper-base_timestamped",
    licence: "MIT",
    files: {
      webgpu: { dtype: { encoder_model: "fp32", decoder_model_merged: "q4" }, bytes: 82_451_730 + 123_738_327 },
      wasm: { dtype: { encoder_model: "q8", decoder_model_merged: "q8" }, bytes: 23_159_167 + 53_712_708 },
    },
    translates: true,
  },
  {
    id: "balanced",
    label: "Balanced",
    hint: "Whisper small: better with accents, noise and other languages",
    repo: "onnx-community/whisper-small_timestamped",
    dir: "whisper-small_timestamped",
    licence: "MIT",
    files: {
      webgpu: { dtype: { encoder_model: "fp32", decoder_model_merged: "q4" }, bytes: 352_791_798 + 233_421_212 },
      wasm: { dtype: { encoder_model: "q8", decoder_model_merged: "q8" }, bytes: 92_240_498 + 156_795_750 },
    },
    translates: true,
  },
  {
    id: "best",
    label: "Best",
    hint: "Whisper large-v3 turbo: most accurate, needs a graphics card",
    repo: "onnx-community/whisper-large-v3-turbo_timestamped",
    dir: "whisper-large-v3-turbo_timestamped",
    licence: "MIT",
    files: {
      webgpu: { dtype: { encoder_model: "q4", decoder_model_merged: "q4" }, bytes: 425_003_939 + 334_207_912 },
    },
    // Turbo was trained without the translate task.
    translates: false,
  },
];

/** The ONNX Runtime engine files, fetched once with the first model. */
export const RUNTIME = { dir: "onnx-runtime", name: "ONNX Runtime Web", licence: "MIT", bytes: 26_861_777 } as const;

export function asrModel(id: AsrModelId): AsrModel {
  return ASR_MODELS.find((m) => m.id === id) ?? ASR_MODELS[0]!;
}

/** Download size for this device, or null when the model cannot run on it. */
export function downloadBytes(m: AsrModel, device: AsrDevice): number | null {
  return m.files[device]?.bytes ?? null;
}

/** "206 MB", "1.2 GB". */
export function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} kB`;
  return `${n} B`;
}

/** WebGPU when the browser gives us an adapter, else the CPU (WASM). */
export async function detectDevice(): Promise<AsrDevice> {
  try {
    const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
    if (gpu && (await gpu.requestAdapter())) return "webgpu";
  } catch {
    /* fall through */
  }
  return "wasm";
}

/** Whisper languages offered in the picker ("" lets the model detect it). */
export const LANGUAGES: readonly { code: string; name: string }[] = [
  { code: "", name: "Detect automatically" },
  { code: "en", name: "English" },
  { code: "hi", name: "Hindi" },
  { code: "bn", name: "Bengali" },
  { code: "ta", name: "Tamil" },
  { code: "te", name: "Telugu" },
  { code: "mr", name: "Marathi" },
  { code: "ur", name: "Urdu" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "it", name: "Italian" },
  { code: "pt", name: "Portuguese" },
  { code: "ru", name: "Russian" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "zh", name: "Chinese" },
  { code: "ar", name: "Arabic" },
  { code: "tr", name: "Turkish" },
  { code: "nl", name: "Dutch" },
  { code: "pl", name: "Polish" },
  { code: "id", name: "Indonesian" },
  { code: "vi", name: "Vietnamese" },
];

/** Background removal models (ADR-012): a matte per frame says what to keep. */
export interface MatteModel {
  kind: "people" | "subject";
  label: string;
  hint: string;
  repo: string;
  dir: string;
  licence: string;
  files: Partial<Record<AsrDevice, { dtype: string; bytes: number }>>;
}

export const MATTE_MODELS: readonly MatteModel[] = [
  {
    kind: "people",
    label: "People",
    hint: "MODNet: fast, made for people (talking heads, presenters)",
    repo: "Xenova/modnet",
    dir: "modnet",
    licence: "Apache-2.0",
    files: { webgpu: { dtype: "fp32", bytes: 25_888_640 }, wasm: { dtype: "uint8", bytes: 6_627_048 } },
  },
  {
    kind: "subject",
    label: "Any subject",
    hint: "BiRefNet lite: products, pets, objects; finer edges, slower, needs a graphics card",
    repo: "onnx-community/BiRefNet_lite-ONNX",
    dir: "BiRefNet_lite-ONNX",
    licence: "MIT",
    files: { webgpu: { dtype: "fp16", bytes: 114_538_221 } },
  },
];

export function matteModel(kind: MatteModel["kind"]): MatteModel {
  return MATTE_MODELS.find((m) => m.kind === kind) ?? MATTE_MODELS[0]!;
}

/** Face detection for face blur (ADR-013): YuNet 2023mar, MIT, 233 kB. */
export const FACE_MODEL = {
  name: "YuNet face detector",
  repo: "opencv/face_detection_yunet",
  dir: "face_detection_yunet",
  url: "https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx",
  licence: "MIT",
  bytes: 232_589,
} as const;
