#!/usr/bin/env bash
# Vercel install step: Rust (toolchain from rust-toolchain.toml), the
# wasm-bindgen CLI that matches Cargo.lock, then the JS workspace.
set -euo pipefail
WASM_BINDGEN=0.2.130
curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none
curl -sL "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/$WASM_BINDGEN/wasm-bindgen-$WASM_BINDGEN-x86_64-unknown-linux-musl.tar.gz" \
  | tar xz -C /tmp
mkdir -p "$HOME/.cargo/bin"
cp "/tmp/wasm-bindgen-$WASM_BINDGEN-x86_64-unknown-linux-musl/wasm-bindgen" "$HOME/.cargo/bin/"
pnpm install --frozen-lockfile
