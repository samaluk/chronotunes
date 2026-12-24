#!/usr/bin/env bash
# Builds or tests the Blood rules in engine/rules with the toolchain pinned in engine/toolchain.
# The toolchain lives in its own cache, because a global wasi-sdk would put its `clang` on PATH.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TOOLCHAIN="$ROOT/engine/toolchain"

if ! command -v mise >/dev/null; then
  echo "mise is required: https://mise.jdx.dev" >&2
  exit 1
fi

export MISE_DATA_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/chronotunes/engine-toolchain"
export MISE_CONFIG_DIR="$MISE_DATA_DIR/config"
export MISE_SYSTEM_CONFIG_DIR="$MISE_DATA_DIR/config"
export MISE_IGNORED_CONFIG_PATHS="$HOME/.config/mise:$ROOT/mise.toml"
export MISE_TRUSTED_CONFIG_PATHS="$TOOLCHAIN"
export MISE_LOCKED=1

cd "$TOOLCHAIN"
mise install --quiet
BLOOD="$(mise where github:anomalyco/blood)/blood"
WASI_BIN="$(mise where github:WebAssembly/wasi-sdk)/bin"

cd "$ROOT/engine/rules"
"$BLOOD" pkg fetch
case "${1:-}" in
  build)
    OUT="$(mktemp -d)"
    trap 'rm -rf "$OUT"' EXIT
    BLOOD_CC="$WASI_BIN/clang" BLOOD_WASM_LD="$WASI_BIN/wasm-ld" \
      "$BLOOD" build chronotunes.root --emit cdylib --opt z --target wasm32-unknown-unknown \
      -o "$OUT/engine.wasm"
    node "$ROOT/scripts/embed-engine.ts" "$OUT/engine.wasm"
    ;;
  test)
    "$BLOOD" check
    "$BLOOD" test --release
    ;;
  *)
    echo "Usage: $0 build|test" >&2
    exit 1
    ;;
esac
