/// <reference lib="webworker" />

import { convertRgba8ToLinearHalf } from './halfFloat';
import type { RawWorkerRequest, RawWorkerResponse } from './rawDecoder.types';
import type { RawDecodeInfo } from '@/types/film';
import { generateUuid } from '@/utils/formatters';

interface Nc41WasmModule {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    unlink(path: string): void;
    mkdir(path: string): void;
  };
  HEAPU16: Uint16Array;
  UTF8ToString(ptr: number): string;
  _nc41_wasm_decode_file(pathPtr: number, halfSize: number): number;
  _nc41_wasm_get_ok(handle: number): number;
  _nc41_wasm_get_error(handle: number): number;
  _nc41_wasm_get_width(handle: number): number;
  _nc41_wasm_get_height(handle: number): number;
  _nc41_wasm_get_half_ptr(handle: number): number;
  _nc41_wasm_get_byte_size(handle: number): number;
  _nc41_wasm_get_camera_model(handle: number): number;
  _nc41_wasm_get_iso(handle: number): number;
  _nc41_wasm_get_shutter(handle: number): number;
  _nc41_wasm_get_aperture(handle: number): number;
  _nc41_wasm_get_focal_length(handle: number): number;
  _nc41_wasm_get_dynamic_range(handle: number): number;
  _nc41_wasm_get_wb_white_r(handle: number): number;
  _nc41_wasm_get_wb_white_g(handle: number): number;
  _nc41_wasm_get_wb_white_b(handle: number): number;
  _nc41_wasm_get_wb_amb_r(handle: number): number;
  _nc41_wasm_get_wb_amb_g(handle: number): number;
  _nc41_wasm_get_wb_amb_b(handle: number): number;
  _nc41_wasm_destroy(handle: number): void;
  _malloc(size: number): number;
  _free(ptr: number): void;
  HEAPU8: Uint8Array;
}

const STANDARD_IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'bmp',
  'gif',
  'avif',
  'heic',
  'heif',
]);

let wasmPromise: Promise<Nc41WasmModule> | null = null;

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : '';
}

function formatExifSummary(
  cameraModel: string,
  iso: number,
  shutter: number,
  aperture: number,
  focalLength: number
): string {
  const parts: string[] = [];
  if (cameraModel.trim()) parts.push(cameraModel.trim());
  if (focalLength > 0) parts.push(`${Math.round(focalLength)}mm`);
  if (aperture > 0) parts.push(`f/${aperture.toFixed(1).replace(/\.0$/, '')}`);
  if (shutter > 0) {
    const s =
      shutter >= 1
        ? `${shutter.toFixed(1).replace(/\.0$/, '')}s`
        : `1/${Math.round(1 / shutter)}s`;
    parts.push(s);
  }
  if (iso > 0) parts.push(`ISO ${Math.round(iso)}`);
  return parts.join(' · ');
}

function formatMegapixels(width: number, height: number): string {
  const mp = (width * height) / 1_000_000;
  return `${mp.toFixed(1)} MP`;
}

async function getWasmModule(): Promise<Nc41WasmModule> {
  if (!wasmPromise) {
    wasmPromise = (async () => {
      const wasmUrl = '/wasm/nc41_raw.js';
      const mod = (await import(/* @vite-ignore */ wasmUrl)) as {
        default: (opts?: Record<string, unknown>) => Promise<Nc41WasmModule>;
      };
      const instance = await mod.default({
        locateFile: (path: string) => `/wasm/${path}`,
      });
      try {
        instance.FS.mkdir('/tmp');
      } catch {
        // /tmp may already exist
      }
      return instance;
    })().catch((err) => {
      wasmPromise = null;
      throw new Error(
        `WASM RAW decoder unavailable (${err instanceof Error ? err.message : String(err)}). ` +
          'Run ./wasm/build_wasm.ps1 with Docker Desktop running to generate public/wasm/nc41_raw.wasm.'
      );
    });
  }
  return wasmPromise;
}

function allocCString(mod: Nc41WasmModule, str: string): number {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(str);
  const ptr = mod._malloc(bytes.length + 1);
  mod.HEAPU8.set(bytes, ptr);
  mod.HEAPU8[ptr + bytes.length] = 0;
  return ptr;
}

async function decodeStandardImage(
  file: Blob,
  fileName: string,
  halfSize: boolean
): Promise<{ width: number; height: number; halfBuffer: Uint16Array; info: RawDecodeInfo }> {
  const bitmap = await createImageBitmap(file);
  const srcWidth = bitmap.width;
  const srcHeight = bitmap.height;

  // Keep preview within 2048px (and full export within 4096px) to stay safely
  // below iOS Safari's 16MP OffscreenCanvas cap and mobile GPU MAX_TEXTURE_SIZE.
  const maxEdge = halfSize ? 2048 : 4096;
  const longest = Math.max(srcWidth, srcHeight);
  const scale = longest > maxEdge ? maxEdge / longest : 1;
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Could not acquire 2D OffscreenCanvas context');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const imgData = ctx.getImageData(0, 0, width, height);
  const converted = convertRgba8ToLinearHalf(imgData.data, width, height);

  const info: RawDecodeInfo = {
    handle: generateUuid(),
    width,
    height,
    cameraModel: '',
    iso: 0,
    shutter: 0,
    aperture: 0,
    focalLength: 0,
    dynamicRange: 100,
    wbWhiteR: converted.wbWhiteR,
    wbWhiteG: converted.wbWhiteG,
    wbWhiteB: converted.wbWhiteB,
    wbAmbR: converted.wbAmbR,
    wbAmbG: converted.wbAmbG,
    wbAmbB: converted.wbAmbB,
    exifSummary: fileName,
    megapixelsText: formatMegapixels(srcWidth, srcHeight),
  };

  return { width, height, halfBuffer: converted.halfBuffer, info };
}

async function decodeRawWithWasm(
  file: Blob,
  fileName: string,
  halfSize: boolean
): Promise<{ width: number; height: number; halfBuffer: Uint16Array; info: RawDecodeInfo }> {
  const mod = await getWasmModule();
  const ext = getExtension(fileName) || 'raw';
  const vfsPath = `/tmp/nc41_in_${Date.now()}.${ext}`;
  const bytes = new Uint8Array(await file.arrayBuffer());

  mod.FS.writeFile(vfsPath, bytes);
  const pathPtr = allocCString(mod, vfsPath);
  let handle = 0;

  try {
    handle = mod._nc41_wasm_decode_file(pathPtr, halfSize ? 1 : 0);
    if (!mod._nc41_wasm_get_ok(handle)) {
      const errMsg = mod.UTF8ToString(mod._nc41_wasm_get_error(handle));
      throw new Error(errMsg || 'LibRaw WASM decode failed');
    }

    const width = mod._nc41_wasm_get_width(handle);
    const height = mod._nc41_wasm_get_height(handle);
    const ptr = mod._nc41_wasm_get_half_ptr(handle);
    const byteSize = mod._nc41_wasm_get_byte_size(handle);
    const u16Count = byteSize >> 1;
    const u16Offset = ptr >> 1;
    const halfBuffer = mod.HEAPU16.slice(u16Offset, u16Offset + u16Count);

    const cameraModel = mod.UTF8ToString(mod._nc41_wasm_get_camera_model(handle));
    const iso = mod._nc41_wasm_get_iso(handle);
    const shutter = mod._nc41_wasm_get_shutter(handle);
    const aperture = mod._nc41_wasm_get_aperture(handle);
    const focalLength = mod._nc41_wasm_get_focal_length(handle);
    const dynamicRange = mod._nc41_wasm_get_dynamic_range(handle);

    const info: RawDecodeInfo = {
      handle: generateUuid(),
      width,
      height,
      cameraModel,
      iso,
      shutter,
      aperture,
      focalLength,
      dynamicRange,
      wbWhiteR: mod._nc41_wasm_get_wb_white_r(handle),
      wbWhiteG: mod._nc41_wasm_get_wb_white_g(handle),
      wbWhiteB: mod._nc41_wasm_get_wb_white_b(handle),
      wbAmbR: mod._nc41_wasm_get_wb_amb_r(handle),
      wbAmbG: mod._nc41_wasm_get_wb_amb_g(handle),
      wbAmbB: mod._nc41_wasm_get_wb_amb_b(handle),
      exifSummary:
        formatExifSummary(cameraModel, iso, shutter, aperture, focalLength) ||
        fileName,
      megapixelsText: formatMegapixels(width, height),
    };

    return { width, height, halfBuffer, info };
  } finally {
    if (handle) mod._nc41_wasm_destroy(handle);
    mod._free(pathPtr);
    try {
      mod.FS.unlink(vfsPath);
    } catch {
      // ignore cleanup error
    }
  }
}

self.onmessage = async (event: MessageEvent<RawWorkerRequest>) => {
  const { id, file, fileName, halfSize } = event.data;
  try {
    const ext = getExtension(fileName);
    const result = STANDARD_IMAGE_EXTENSIONS.has(ext)
      ? await decodeStandardImage(file, fileName, halfSize)
      : await decodeRawWithWasm(file, fileName, halfSize);

    const msg: RawWorkerResponse = {
      id,
      ok: true,
      width: result.width,
      height: result.height,
      halfBuffer: result.halfBuffer.buffer as ArrayBuffer,
      info: result.info,
    };
    self.postMessage(msg, [msg.halfBuffer]);
  } catch (err) {
    const msg: RawWorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(msg);
  }
};
