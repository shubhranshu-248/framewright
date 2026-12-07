import { defineConfig } from "vite";
import { resolve } from "path";

export default defineConfig({
  server: {
    headers: {
      // Cross-origin isolation for SharedArrayBuffer + WASM threads (ADR-009).
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
    fs: {
      // Allow serving fixture files and packages from outside apps/spike.
      allow: ["../.."],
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
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        bench: resolve(__dirname, "bench.html"),
      },
    },
  },
  // Serve generated fixtures at /fixtures/ during dev.
  publicDir: false,
  plugins: [
    {
      name: "serve-fixtures",
      configureServer(server) {
        // Map /fixtures/* to tests/fixtures/generated/*
        server.middlewares.use("/fixtures", (req, res, next) => {
          if (req.url) {
            const fsPath = resolve(__dirname, "../../tests/fixtures/generated", req.url);
            res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
            import("fs").then((fs) => {
              if (fs.existsSync(fsPath)) {
                res.setHeader("Content-Type", "video/mp4");
                fs.createReadStream(fsPath).pipe(res);
              } else {
                next();
              }
            });
          } else {
            next();
          }
        });
      },
    },
  ],
});
