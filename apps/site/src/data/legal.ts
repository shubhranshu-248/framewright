export const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms of use" },
  { href: "/licence", label: "Licence and notices" },
  { href: "/security", label: "Security" },
  { href: "/code-signing", label: "Code signing policy" },
  { href: "/accessibility", label: "Accessibility" },
];

/** Date the legal drafts were last changed. */
export const LEGAL_UPDATED = "19 December 2026";

/** Main third-party code in the editor, with its licence. */
export const THIRD_PARTY: { name: string; use: string; licence: string; url: string }[] = [
  { name: "wgpu", use: "GPU rendering engine", licence: "MIT or Apache-2.0", url: "https://github.com/gfx-rs/wgpu" },
  { name: "Loro", use: "Project document and undo history", licence: "MIT", url: "https://github.com/loro-dev/loro" },
  { name: "wasm-bindgen", use: "Engine bindings", licence: "MIT or Apache-2.0", url: "https://github.com/rustwasm/wasm-bindgen" },
  { name: "Mediabunny", use: "Reading and writing media files", licence: "MPL-2.0", url: "https://github.com/Vanilagy/mediabunny" },
  { name: "React", use: "User interface", licence: "MIT", url: "https://github.com/facebook/react" },
  { name: "Zustand", use: "App state", licence: "MIT", url: "https://github.com/pmndrs/zustand" },
  { name: "Lucide", use: "Icons", licence: "ISC", url: "https://github.com/lucide-icons/lucide" },
  { name: "ONNX Runtime Web", use: "Runs the AI models", licence: "MIT", url: "https://github.com/microsoft/onnxruntime" },
  { name: "Transformers.js", use: "Speech-to-text and translation pipelines", licence: "Apache-2.0", url: "https://github.com/huggingface/transformers.js" },
  { name: "web-noise-suppressor (GTCRN)", use: "Enhance speech", licence: "MIT", url: "https://github.com/sapphi-red/web-noise-suppressor" },
  { name: "misaki-js", use: "Pronunciation for AI voiceover", licence: "Apache-2.0", url: "https://www.npmjs.com/package/misaki-js" },
  { name: "Tauri", use: "Windows app shell and installer", licence: "MIT or Apache-2.0", url: "https://github.com/tauri-apps/tauri" },
  { name: "Space Grotesk, JetBrains Mono, Noto Sans Devanagari", use: "Fonts", licence: "SIL OFL-1.1", url: "https://fontsource.org" },
];
