import { defineConfig } from "astro/config";

// Static product site (W1). No server, no cookies, no third-party requests:
// fonts are bundled, and the "Will it run?" check runs in the visitor's browser.
export default defineConfig({
  site: "https://framewright.shubhranshusahu.in",
  output: "static",
  build: { inlineStylesheets: "auto" },
  vite: {
    // The compatibility check reuses the editor's own tier rules.
    server: { fs: { allow: ["..", "../.."] } },
  },
});
