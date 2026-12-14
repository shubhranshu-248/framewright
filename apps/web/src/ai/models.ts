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

/** What this machine has: WebGPU at all, and a graphics card of its own (not an Intel iGPU). */
export interface Hardware {
  webgpu: boolean;
  discrete: boolean;
}

export async function detectHardware(): Promise<Hardware> {
  try {
    const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
    const a = gpu ? await gpu.requestAdapter({ powerPreference: "high-performance" }) : null;
    if (!a) return { webgpu: false, discrete: false };
    const info = (a as GPUAdapter & { info?: { vendor?: string; isFallbackAdapter?: boolean } }).info;
    const vendor = info?.vendor ?? "";
    return { webgpu: true, discrete: !!vendor && !/intel/i.test(vendor) && !info?.isFallbackAdapter };
  } catch {
    return { webgpu: false, discrete: false };
  }
}

/**
 * Where a speech model runs fastest (ADR-011, measured): word-by-word
 * decoding makes small models quicker on the processor than even an RTX
 * 4080, and an Intel iGPU loses to the processor for both base and small.
 * Turbo needs WebGPU and wins on a graphics card. Null: cannot run here.
 */
export function asrDeviceFor(m: AsrModel, hw: Hardware): AsrDevice | null {
  if (m.id === "best") return hw.webgpu ? "webgpu" : null;
  if (m.id === "balanced") return hw.discrete ? "webgpu" : "wasm";
  return "wasm";
}

/** The first choice offered: the most accurate model when a graphics card makes it quick, else Fast. */
export function defaultAsrModel(hw: Hardware): AsrModelId {
  return hw.discrete ? "best" : "fast";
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
  kind: "people" | "subject" | "object";
  label: string;
  hint: string;
  repo: string;
  dir: string;
  licence: string;
  files: Partial<Record<AsrDevice, { dtype: string; bytes: number }>>;
  /** Not offered: it does not run in today's browsers (see the note on the model). */
  paused?: string;
}

/**
 * Where background removal runs. Laptop bench 13 Dec: MODNet on WebGPU
 * gave broken mattes until the WebGPU provider was told to keep the NCHW
 * layout (matte.worker.ts); with it the output matches the processor's
 * (mean difference 3.6e-7) and an RTX 4080 Laptop does 7-8 fps on 1080p
 * against 1.2-2 fps on the processor. An Intel iGPU (1.4 fps) is no faster
 * than the processor, so only a graphics card of its own gets WebGPU.
 */
export function matteDeviceFor(hw: Hardware): AsrDevice {
  return hw.discrete ? "webgpu" : "wasm";
}

/**
 * Where face finding runs. Laptop bench 13 Dec: the processor is fastest
 * (22-28 samples a second, against 7-8.5 on the RTX and 4-4.6 on the iGPU)
 * with identical boxes, so it always runs there.
 */
export const FACE_DEVICE: AsrDevice = "wasm";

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
    // Laptop bench 13 Dec: WebGPU stops with "Too many storage buffers in
    // shader (17, max 16)" on both GPUs, and the processor runs out of memory.
    paused: "Any subject does not run in browsers yet",
  },
  {
    kind: "object",
    label: "Picked object",
    hint: "SlimSAM (Segment Anything): click the thing to keep, it is followed through the clip",
    repo: "Xenova/slimsam-77-uniform",
    dir: "slimsam-77-uniform",
    licence: "Apache-2.0",
    // Vision encoder + prompt decoder: 23.3 + 16.6 MB in fp32, 8.88 + 4.9 MB quantized.
    files: { webgpu: { dtype: "fp32", bytes: 39_900_000 }, wasm: { dtype: "q8", bytes: 13_780_000 } },
  },
];

export function matteModel(kind: MatteModel["kind"]): MatteModel {
  return MATTE_MODELS.find((m) => m.kind === kind) ?? MATTE_MODELS[0]!;
}

/**
 * Upscaling on export (ADR-017): Real-ESRGAN general x4v3 (SRVGGNetCompact,
 * 1.2 M parameters), BSD-3-Clause like the upstream weights. Four times the
 * size in one pass; dynamic width and height.
 */
export const UPSCALE_MODEL = {
  name: "Real-ESRGAN general x4v3",
  repo: "jonathanst29/tinier-upscale-models",
  dir: "tinier-upscale-models",
  url: "https://huggingface.co/jonathanst29/tinier-upscale-models/resolve/main/realesr-general-x4v3.onnx",
  licence: "BSD-3-Clause",
  bytes: 4_600_000,
  factor: 4,
} as const;

/** Face detection for face blur (ADR-013): YuNet 2023mar, MIT, 233 kB. */
export const FACE_MODEL = {
  name: "YuNet face detector",
  repo: "opencv/face_detection_yunet",
  dir: "face_detection_yunet",
  url: "https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx",
  licence: "MIT",
  bytes: 232_589,
} as const;

/**
 * Smooth slow motion on export (ADR-018): RIFE 4.6 frame interpolation, MIT
 * (Practical-RIFE weights, vs-rife network code), converted once to ONNX with
 * half-precision weights. It ships with the app (public/models), so there is
 * nothing to download or delete. Width and height must be multiples of 32.
 */
export const INTERPOLATE_MODEL = {
  name: "RIFE 4.6",
  file: "models/rife-4.6.onnx",
  licence: "MIT",
  bytes: 10_709_342,
  multiple: 32,
} as const;

/**
 * Voice and music separation (ADR-019): HT-Demucs (Meta's hybrid transformer
 * Demucs, MIT weights), exported to one ONNX graph with the STFT inside and
 * weights stored at half precision. Stereo 44.1 kHz in segments of 7.8 s;
 * stems out in the order drums, bass, other, vocals. Downloaded on first
 * use, deletable in Storage.
 */
export const STEMS_MODEL = {
  name: "HT-Demucs",
  repo: "StemSplitio/htdemucs-onnx",
  dir: "htdemucs-onnx",
  url: "https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/main/htdemucs_fp16weights.onnx",
  licence: "MIT",
  bytes: 166_000_000,
  rate: 44100,
  segment: 343_980,
} as const;

/**
 * AI voice-over from typed text (ADR-020): Kokoro 82M v1.0 (Apache-2.0),
 * 8-bit, 24 kHz, with misaki-js (Apache-2.0, no eSpeak) turning English text
 * into Kokoro's phonemes. Model, voices and pronunciation data download on
 * first use and can be deleted in Storage.
 */
export const TTS_MODEL = {
  name: "Kokoro 82M",
  repo: "onnx-community/Kokoro-82M-v1.0-ONNX",
  dir: "Kokoro-82M-v1.0-ONNX",
  base: "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/",
  file: "onnx/model_quantized.onnx",
  licence: "Apache-2.0",
  bytes: 92_400_000,
  /** Pronunciation data (gzip over the wire is about 7 MB per accent). */
  g2p: { name: "misaki-js", base: "https://cdn.jsdelivr.net/npm/misaki-js@0.2.0/data/", licence: "Apache-2.0", bytes: 14_000_000 },
  rate: 24000,
  /** Tokens per run, without the two pads. */
  maxTokens: 510,
} as const;

/** The voices offered, best first (quality grades from Kokoro's VOICES.md). */
export const TTS_VOICES = [
  { id: "af_heart", label: "Heart (US, female)" },
  { id: "af_bella", label: "Bella (US, female)" },
  { id: "af_nicole", label: "Nicole (US, female, soft)" },
  { id: "am_michael", label: "Michael (US, male)" },
  { id: "am_fenrir", label: "Fenrir (US, male)" },
  { id: "am_puck", label: "Puck (US, male)" },
  { id: "bf_emma", label: "Emma (UK, female)" },
  { id: "bf_isabella", label: "Isabella (UK, female)" },
  { id: "bm_george", label: "George (UK, male)" },
  { id: "bm_fable", label: "Fable (UK, male)" },
] as const;

export type TtsVoice = (typeof TTS_VOICES)[number]["id"];
