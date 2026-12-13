/// <reference types="vitest/config" />
import { defaultClientConditions, defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const isolation = {
  // Cross-origin isolation for SharedArrayBuffer and WASM threads (ADR-009).
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react()],
  // ONNX Runtime's engine (.wasm, 27 MB) is fetched with the first AI model
  // and kept in OPFS, not shipped in the app (section 9).
  resolve: { conditions: ["onnxruntime-web-use-extern-wasm", ...defaultClientConditions] },
  server: { headers: isolation },
  preview: { headers: isolation },
  // The speech worker loads transformers.js and ONNX Runtime as ES modules.
  worker: { format: "es" },
  build: {
    target: "es2023",
    // One chunk per page so the first paint only parses the shell; the
    // other pages are fetched in idle time right after (see preload.ts).
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react")) return "react";
          return undefined;
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
