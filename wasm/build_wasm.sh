#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CPP_DIR="$(cd "$WEB_ROOT/../nc41-lab-react-native/modules/nc41-engine/cpp" && pwd)"
OUT_DIR="$WEB_ROOT/public/wasm"

mkdir -p "$OUT_DIR"

echo "Building nc41_raw.wasm using Docker emscripten/emsdk..."
docker run --rm \
  -v "$WEB_ROOT:/src" \
  -v "$CPP_DIR:/cpp:ro" \
  emscripten/emsdk:latest \
  bash -c "emcmake cmake -S /src/wasm -B /tmp/nc41_build -DCPP_SHARED_DIR=/cpp && cmake --build /tmp/nc41_build -j\$(nproc) && cp /tmp/nc41_build/nc41_raw.js /tmp/nc41_build/nc41_raw.wasm /src/public/wasm/"

echo "Done! Output written to $OUT_DIR"
