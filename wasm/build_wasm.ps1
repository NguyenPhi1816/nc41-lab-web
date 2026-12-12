$ErrorActionPreference = "Stop"

$WebRoot = Resolve-Path "$PSScriptRoot\.."
$CppDir = Resolve-Path "$WebRoot\..\nc41-lab-react-native\modules\nc41-engine\cpp"
$OutDir = Join-Path $WebRoot "public\wasm"

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Write-Host "Building nc41_raw.wasm using Docker emscripten/emsdk..."
docker run --rm `
  -v "${WebRoot}:/src" `
  -v "${CppDir}:/cpp:ro" `
  emscripten/emsdk:latest `
  bash -c "emcmake cmake -S /src/wasm -B /tmp/nc41_build -DCPP_SHARED_DIR=/cpp && cmake --build /tmp/nc41_build -j`$(nproc) && cp /tmp/nc41_build/nc41_raw.js /tmp/nc41_build/nc41_raw.wasm /src/public/wasm/"

Write-Host "Done! Output written to $OutDir"
