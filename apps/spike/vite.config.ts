import { defineConfig } from "vite";

export default defineConfig({
  server: {
    headers: {
      // Cross-origin isolation for SharedArrayBuffer + WASM threads (ADR-009).
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  preview: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  build: {
    target: "esnext",
  },
});
