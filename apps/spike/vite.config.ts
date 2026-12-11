import { defineConfig } from "vite";
import { resolve, sep } from "path";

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
        const base = resolve(__dirname, "../../tests/fixtures/generated");
        server.middlewares.use("/fixtures", (req, res, next) => {
          // req.url is relative to the mount point ("/bars-1080p30.mp4?x=1").
          // Strip the query and leading slashes: resolve() treats a leading
          // slash as the filesystem root, which made every request miss.
          const rel = decodeURIComponent((req.url ?? "").split("?")[0] ?? "").replace(/^\/+/, "");
          const fsPath = resolve(base, rel);
          if (!rel || !fsPath.startsWith(base + sep)) {
            next();
            return;
          }
          import("fs").then((fs) => {
            if (!fs.existsSync(fsPath) || !fs.statSync(fsPath).isFile()) {
              res.statusCode = 404;
              res.end();
              return;
            }
            res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
            res.setHeader("Content-Type", fsPath.endsWith(".json") ? "application/json" : "video/mp4");
            res.setHeader("Content-Length", String(fs.statSync(fsPath).size));
            fs.createReadStream(fsPath).pipe(res);
          });
        });
      },
    },
  ],
});
