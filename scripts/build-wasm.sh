#!/usr/bin/env bash
# Builds crates/fw-wasm into packages/engine-wasm.
#   pkg/       browser build with WASM threads (atomics, shared memory)
#   pkg-node/  single-threaded Node build, used by unit tests
set -euo pipefail
cd "$(dirname "$0")/.."
PROFILE="${PROFILE:-release}"
OUT=packages/engine-wasm

RUSTFLAGS='-C target-feature=+atomics,+bulk-memory,+mutable-globals' \
  cargo build -p fw-wasm --target wasm32-unknown-unknown --profile "$PROFILE" \
  -Z build-std=std,panic_abort --target-dir target/wasm-threads
wasm-bindgen --target web --out-dir "$OUT/pkg" \
  "target/wasm-threads/wasm32-unknown-unknown/$PROFILE/fw_wasm.wasm"

cargo build -p fw-wasm --target wasm32-unknown-unknown --profile "$PROFILE" --target-dir target/wasm-node
wasm-bindgen --target nodejs --out-dir "$OUT/pkg-node" \
  "target/wasm-node/wasm32-unknown-unknown/$PROFILE/fw_wasm.wasm"
# wasm-bindgen's nodejs output is CommonJS; the workspace packages are ESM.
echo '{ "type": "commonjs" }' > "$OUT/pkg-node/package.json"
