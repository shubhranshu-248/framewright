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

# Shrink the browser build (about 6.0 MB -> 3.1 MB). Skip with WASM_OPT=0.
if [ "${WASM_OPT:-1}" != "0" ] && [ "$PROFILE" = "release" ]; then
  npx -y -p binaryen@132 wasm-opt -O3 \
    --enable-threads --enable-bulk-memory --enable-mutable-globals \
    --enable-nontrapping-float-to-int --enable-sign-ext --enable-reference-types --enable-multivalue \
    "$OUT/pkg/fw_wasm_bg.wasm" -o "$OUT/pkg/fw_wasm_bg.wasm"
fi

cargo build -p fw-wasm --target wasm32-unknown-unknown --profile "$PROFILE" --target-dir target/wasm-node
wasm-bindgen --target nodejs --out-dir "$OUT/pkg-node" \
  "target/wasm-node/wasm32-unknown-unknown/$PROFILE/fw_wasm.wasm"
# wasm-bindgen's nodejs output is CommonJS; the workspace packages are ESM.
echo '{ "type": "commonjs" }' > "$OUT/pkg-node/package.json"
