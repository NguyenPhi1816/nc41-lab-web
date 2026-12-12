#include "raw_core.hpp"

#include <emscripten/emscripten.h>
#include <cstdint>

struct WasmRawHandle {
    Nc41RawDecodeResult result;
};

extern "C" {

EMSCRIPTEN_KEEPALIVE
WasmRawHandle* nc41_wasm_decode_file(const char* path, int halfSize) {
    auto* handle = new WasmRawHandle();
    handle->result = nc41_decode_raw_file(path, halfSize != 0);
    return handle;
}

EMSCRIPTEN_KEEPALIVE
WasmRawHandle* nc41_wasm_convert_rgba8(const uint8_t* rgbaPixels, int width, int height) {
    auto* handle = new WasmRawHandle();
    handle->result = nc41_convert_rgba8_to_half(rgbaPixels, width, height);
    return handle;
}

EMSCRIPTEN_KEEPALIVE
int nc41_wasm_get_ok(const WasmRawHandle* handle) {
    return (handle && handle->result.ok()) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
const char* nc41_wasm_get_error(const WasmRawHandle* handle) {
    if (!handle) return "Null WASM handle";
    return handle->result.error.c_str();
}

EMSCRIPTEN_KEEPALIVE
int nc41_wasm_get_width(const WasmRawHandle* handle) {
    return handle ? handle->result.width : 0;
}

EMSCRIPTEN_KEEPALIVE
int nc41_wasm_get_height(const WasmRawHandle* handle) {
    return handle ? handle->result.height : 0;
}

EMSCRIPTEN_KEEPALIVE
const uint16_t* nc41_wasm_get_half_ptr(const WasmRawHandle* handle) {
    return handle ? handle->result.halfBuffer : nullptr;
}

EMSCRIPTEN_KEEPALIVE
int nc41_wasm_get_byte_size(const WasmRawHandle* handle) {
    return handle ? static_cast<int>(handle->result.byteSize) : 0;
}

EMSCRIPTEN_KEEPALIVE
const char* nc41_wasm_get_camera_model(const WasmRawHandle* handle) {
    return handle ? handle->result.cameraModel.c_str() : "";
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_iso(const WasmRawHandle* handle) {
    return handle ? handle->result.iso : 0.0f;
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_shutter(const WasmRawHandle* handle) {
    return handle ? handle->result.shutter : 0.0f;
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_aperture(const WasmRawHandle* handle) {
    return handle ? handle->result.aperture : 0.0f;
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_focal_length(const WasmRawHandle* handle) {
    return handle ? handle->result.focalLength : 0.0f;
}

EMSCRIPTEN_KEEPALIVE
int nc41_wasm_get_dynamic_range(const WasmRawHandle* handle) {
    return handle ? handle->result.dynamicRange : 100;
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_wb_white_r(const WasmRawHandle* handle) {
    return handle ? handle->result.wbWhiteR : 1.0f;
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_wb_white_g(const WasmRawHandle* handle) {
    return handle ? handle->result.wbWhiteG : 1.0f;
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_wb_white_b(const WasmRawHandle* handle) {
    return handle ? handle->result.wbWhiteB : 1.0f;
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_wb_amb_r(const WasmRawHandle* handle) {
    return handle ? handle->result.wbAmbR : 1.0f;
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_wb_amb_g(const WasmRawHandle* handle) {
    return handle ? handle->result.wbAmbG : 1.0f;
}

EMSCRIPTEN_KEEPALIVE
float nc41_wasm_get_wb_amb_b(const WasmRawHandle* handle) {
    return handle ? handle->result.wbAmbB : 1.0f;
}

EMSCRIPTEN_KEEPALIVE
void nc41_wasm_destroy(WasmRawHandle* handle) {
    if (!handle) return;
    if (handle->result.halfBuffer) {
        nc41_free_buffer(handle->result.halfBuffer);
        handle->result.halfBuffer = nullptr;
    }
    delete handle;
}

} // extern "C"
