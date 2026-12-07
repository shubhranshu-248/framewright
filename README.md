# Framewright

Studio-grade video editing. Right in your browser.

A professional, end-to-end video editor that runs entirely on the user's own machine — in the browser as an installable PWA, and later as a Tauri desktop app built from the same engine. Media never leaves the device.

## Status

**Phase 1 — Engine spike.** Proving that the browser can composite, play and export professional video in real time on consumer GPUs.

## Repository layout

```
crates/           Rust engine (compiled to WASM for the browser, native for desktop)
  fw-core/        Time math, model types, timeline evaluation
  fw-render/      wgpu compositor, render graph, WGSL shaders
  fw-wasm/        WASM bindings (wasm-bindgen, threads)
apps/
  spike/          P1 throwaway spike page (Vite)
tests/
  fixtures/       Generated test media
  golden/         Reference frames for golden-frame tests
docs/             Architecture and format documentation
```

## Building

Requires nightly Rust (for WASM threads) and Node LTS.

```bash
# Install Rust (nightly, with wasm32 target)
rustup install nightly
rustup target add wasm32-unknown-unknown --toolchain nightly

# Build the WASM module
cd crates/fw-wasm
wasm-pack build --target web

# Run the spike
cd ../../apps/spike
npm install
npm run dev
```

## Licence

AGPL-3.0-or-later. See [LICENSE](LICENSE).
