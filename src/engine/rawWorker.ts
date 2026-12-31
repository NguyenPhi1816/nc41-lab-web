/// <reference lib="webworker" />

import { convertRgba8ToLinearHalf } from './halfFloat';
import type { RawWorkerRequest, RawWorkerResponse } from './rawDecoder.types';
import type { RawDecodeInfo } from '@/types/film';
import { generateUuid } from '@/utils/formatters';
import {
  getFileExtension,
  isJpegFileName,
  isRawFileName,
  RAW_UNSUPPORTED_MESSAGE,
} from '@/utils/rawFiles';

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

const RAF_MAGIC = 'FUJIFILMCCD-RAW ';

let wasmPromise: Promise<Nc41WasmModule> | null = null;
let wasmUnavailableError: Error | null = null;

function getExtension(fileName: string): string {
  return getFileExtension(fileName);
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
  if (wasmUnavailableError) {
    throw wasmUnavailableError;
  }
  if (!wasmPromise) {
    wasmPromise = (async () => {
      const wasmBaseUrl = new URL('/wasm/', self.location.origin).href;
      const scriptUrl = `${wasmBaseUrl}nc41_raw.js`;
      const response = await fetch(scriptUrl, { credentials: 'same-origin' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while fetching ${scriptUrl}`);
      }
      const scriptSource = await response.text();
      if (scriptSource.trimStart().startsWith('<')) {
        throw new Error('nc41_raw.js not found (received HTML fallback)');
      }

      const blobUrl = URL.createObjectURL(
        new Blob([scriptSource], { type: 'text/javascript' })
      );
      let mod: {
        default?: (opts?: Record<string, unknown>) => Promise<Nc41WasmModule>;
      };
      try {
        mod = (await import(/* @vite-ignore */ blobUrl)) as {
          default?: (opts?: Record<string, unknown>) => Promise<Nc41WasmModule>;
        };
      } finally {
        URL.revokeObjectURL(blobUrl);
      }

      if (typeof mod?.default !== 'function') {
        throw new Error('Invalid nc41_raw.js module export');
      }
      const instance = await mod.default({
        locateFile: (path: string) => `${wasmBaseUrl}${path}`,
      });
      try {
        instance.FS.mkdir('/tmp');
      } catch {
        // /tmp may already exist
      }
      return instance;
    })().catch((err) => {
      wasmPromise = null;
      const wrapped = new Error(
        `WASM RAW decoder unavailable (${err instanceof Error ? err.message : String(err)}). ` +
          'Run ./wasm/build_wasm.ps1 with Docker Desktop running to generate public/wasm/nc41_raw.wasm.'
      );
      wasmUnavailableError = wrapped;
      throw wrapped;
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

// =========================================================================
// Embedded JPEG + EXIF Extraction Fallback (for .RAF & other Camera RAWs)
// =========================================================================

interface ParsedExifMetadata {
  cameraModel: string;
  iso: number;
  shutter: number;
  aperture: number;
  focalLength: number;
}

function readAsciiString(
  bytes: Uint8Array,
  start: number,
  maxLength: number
): string {
  const end = Math.min(bytes.length, start + maxLength);
  let out = '';
  for (let i = start; i < end; i++) {
    const ch = bytes[i];
    if (ch === 0) break;
    if (ch >= 32 && ch <= 126) {
      out += String.fromCharCode(ch);
    }
  }
  return out.trim();
}

function isFujifilmRaf(bytes: Uint8Array): boolean {
  if (bytes.length < 96) return false;
  for (let i = 0; i < RAF_MAGIC.length; i++) {
    if (bytes[i] !== RAF_MAGIC.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

function extractFujifilmRafPreview(bytes: Uint8Array): {
  jpegBytes: Uint8Array;
  cameraModel: string;
} | null {
  if (!isFujifilmRaf(bytes)) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jpegOffset = view.getUint32(84, false);
  const jpegLength = view.getUint32(88, false);
  const cameraModel = readAsciiString(bytes, 28, 32);

  if (
    jpegOffset >= 96 &&
    jpegLength > 256 &&
    jpegOffset + jpegLength <= bytes.length &&
    bytes[jpegOffset] === 0xff &&
    bytes[jpegOffset + 1] === 0xd8
  ) {
    return {
      jpegBytes: bytes.subarray(jpegOffset, jpegOffset + jpegLength),
      cameraModel,
    };
  }
  return null;
}

/**
 * Walks JPEG markers properly from SOI (0xFF 0xD8) to EOI (0xFF 0xD9),
 * skipping APPn segments cleanly so nested EXIF thumbnails don't terminate early.
 */
function findJpegStreamEnd(bytes: Uint8Array, start: number): number {
  const len = bytes.length;
  if (start + 4 > len || bytes[start] !== 0xff || bytes[start + 1] !== 0xd8) {
    return -1;
  }

  let pos = start + 2;
  let sawFrameHeader = false;

  while (pos + 1 < len) {
    if (bytes[pos] !== 0xff) {
      return -1;
    }
    // Skip fill 0xFF bytes
    while (pos < len && bytes[pos] === 0xff) {
      pos++;
    }
    if (pos >= len) return -1;

    const marker = bytes[pos++];

    // Standalone markers without length
    if (marker === 0xd9) {
      return sawFrameHeader ? pos : -1;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    // Start of Frame markers (SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15)
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      sawFrameHeader = true;
    }

    if (pos + 2 > len) return -1;
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2 || pos + segLen > len) {
      return -1;
    }
    pos += segLen;

    // Start of Scan (0xDA): scan entropy-coded data until next real marker
    if (marker === 0xda) {
      while (pos + 1 < len) {
        if (bytes[pos] !== 0xff) {
          pos++;
          continue;
        }
        const next = bytes[pos + 1];
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
          pos += 2;
          continue;
        }
        if (next === 0xff) {
          pos++;
          continue;
        }
        if (next === 0xd9) {
          return pos + 2;
        }
        // Another marker (e.g. progressive JPEG second scan / DHT)
        break;
      }
    }
  }

  return -1;
}

/**
 * Scans a generic RAW file (DNG, ARW, CR2, CR3, NEF, ORF, RW2, RAF variants)
 * and extracts the largest valid embedded JPEG preview.
 */
function extractLargestEmbeddedJpeg(bytes: Uint8Array): Uint8Array | null {
  const len = bytes.length;
  let bestStart = -1;
  let bestEnd = -1;
  let bestSize = 0;

  // Limit scan iterations on very large files while still finding full previews
  for (let i = 0; i < len - 4; i++) {
    if (bytes[i] !== 0xff || bytes[i + 1] !== 0xd8 || bytes[i + 2] !== 0xff) {
      continue;
    }
    const nextMarker = bytes[i + 3];
    // Common valid JPEG first markers after SOI: APP0..APP15, DQT, DHT, SOF0/2, COM
    const isLikelyJpeg =
      (nextMarker >= 0xe0 && nextMarker <= 0xef) ||
      nextMarker === 0xdb ||
      nextMarker === 0xc4 ||
      nextMarker === 0xc0 ||
      nextMarker === 0xc2 ||
      nextMarker === 0xfe;
    if (!isLikelyJpeg) continue;

    const end = findJpegStreamEnd(bytes, i);
    if (end > i) {
      const size = end - i;
      if (size > bestSize) {
        bestSize = size;
        bestStart = i;
        bestEnd = end;
      }
      // Jump past this embedded JPEG to avoid re-scanning nested bytes
      i = end - 1;
    }
  }

  if (bestStart >= 0 && bestSize > 1024) {
    return bytes.subarray(bestStart, bestEnd);
  }
  return null;
}

function parseExifFromJpeg(
  jpegBytes: Uint8Array,
  fallbackCameraModel = ''
): ParsedExifMetadata {
  const result: ParsedExifMetadata = {
    cameraModel: fallbackCameraModel,
    iso: 0,
    shutter: 0,
    aperture: 0,
    focalLength: 0,
  };

  if (
    jpegBytes.length < 16 ||
    jpegBytes[0] !== 0xff ||
    jpegBytes[1] !== 0xd8
  ) {
    return result;
  }

  const view = new DataView(
    jpegBytes.buffer,
    jpegBytes.byteOffset,
    jpegBytes.byteLength
  );

  let pos = 2;
  while (pos + 4 < jpegBytes.length) {
    if (jpegBytes[pos] !== 0xff) break;
    while (pos < jpegBytes.length && jpegBytes[pos] === 0xff) pos++;
    if (pos >= jpegBytes.length) break;

    const marker = jpegBytes[pos++];
    if (marker === 0xda || marker === 0xd9) break;
    if (pos + 2 > jpegBytes.length) break;

    const segLen = view.getUint16(pos, false);
    if (segLen < 2 || pos + segLen > jpegBytes.length) break;

    // APP1 EXIF segment
    if (marker === 0xe1 && segLen >= 16) {
      const header = readAsciiString(jpegBytes, pos + 2, 6);
      if (header === 'Exif') {
        const tiffStart = pos + 8;
        if (tiffStart + 8 <= jpegBytes.length) {
          const byteOrder = view.getUint16(tiffStart, false);
          const littleEndian = byteOrder === 0x4949;
          if (byteOrder === 0x4949 || byteOrder === 0x4d4d) {
            const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
            parseTiffExif(
              jpegBytes,
              view,
              tiffStart,
              tiffStart + firstIfdOffset,
              littleEndian,
              result
            );
            break;
          }
        }
      }
    }

    pos += segLen;
  }

  return result;
}

function readTiffRational(
  view: DataView,
  tiffStart: number,
  offset: number,
  littleEndian: boolean,
  signed = false
): number {
  const addr = tiffStart + offset;
  if (addr < tiffStart || addr + 8 > view.byteLength) return 0;
  const num = signed
    ? view.getInt32(addr, littleEndian)
    : view.getUint32(addr, littleEndian);
  const den = signed
    ? view.getInt32(addr + 4, littleEndian)
    : view.getUint32(addr + 4, littleEndian);
  if (!den) return 0;
  return num / den;
}

function parseTiffExif(
  bytes: Uint8Array,
  view: DataView,
  tiffStart: number,
  ifd0Pos: number,
  littleEndian: boolean,
  out: ParsedExifMetadata
): void {
  if (ifd0Pos < tiffStart || ifd0Pos + 2 > bytes.length) return;

  const entryCount = view.getUint16(ifd0Pos, littleEndian);
  let exifIfdOffset = 0;

  for (let i = 0; i < entryCount; i++) {
    const entryPos = ifd0Pos + 2 + i * 12;
    if (entryPos + 12 > bytes.length) break;

    const tag = view.getUint16(entryPos, littleEndian);
    const type = view.getUint16(entryPos + 2, littleEndian);
    const count = view.getUint32(entryPos + 4, littleEndian);

    // Model (0x0110)
    if (tag === 0x0110 && type === 2 && count > 0 && count < 128) {
      const strAddr =
        count <= 4
          ? entryPos + 8
          : tiffStart + view.getUint32(entryPos + 8, littleEndian);
      if (strAddr >= tiffStart && strAddr < bytes.length) {
        const model = readAsciiString(bytes, strAddr, count);
        if (model) out.cameraModel = model;
      }
    }

    // ExifIFDPointer (0x8769)
    if (tag === 0x8769) {
      exifIfdOffset = view.getUint32(entryPos + 8, littleEndian);
    }
  }

  if (!exifIfdOffset) return;

  const exifPos = tiffStart + exifIfdOffset;
  if (exifPos < tiffStart || exifPos + 2 > bytes.length) return;
  const exifEntries = view.getUint16(exifPos, littleEndian);

  for (let i = 0; i < exifEntries; i++) {
    const entryPos = exifPos + 2 + i * 12;
    if (entryPos + 12 > bytes.length) break;

    const tag = view.getUint16(entryPos, littleEndian);
    const type = view.getUint16(entryPos + 2, littleEndian);
    const valueOffset = view.getUint32(entryPos + 8, littleEndian);

    // ExposureTime (0x829A) - RATIONAL
    if (tag === 0x829a && type === 5) {
      const val = readTiffRational(view, tiffStart, valueOffset, littleEndian);
      if (val > 0 && Number.isFinite(val)) out.shutter = val;
    }

    // FNumber (0x829D) - RATIONAL
    if (tag === 0x829d && type === 5) {
      const val = readTiffRational(view, tiffStart, valueOffset, littleEndian);
      if (val > 0 && Number.isFinite(val)) out.aperture = val;
    }

    // ISOSpeedRatings / PhotographicSensitivity (0x8827) - SHORT
    if (tag === 0x8827 && type === 3) {
      const val = view.getUint16(entryPos + 8, littleEndian);
      if (val > 0) out.iso = val;
    }

    // FocalLength (0x920A) - RATIONAL
    if (tag === 0x920a && type === 5) {
      const val = readTiffRational(view, tiffStart, valueOffset, littleEndian);
      if (val > 0 && Number.isFinite(val)) out.focalLength = val;
    }
  }
}

async function decodeEmbeddedRawPreview(
  file: Blob,
  fileName: string,
  halfSize: boolean,
  exifOverride?: ParsedExifMetadata
): Promise<{
  width: number;
  height: number;
  halfBuffer: Uint16Array;
  info: RawDecodeInfo;
}> {
  const bitmap = await createImageBitmap(file);
  const srcWidth = bitmap.width;
  const srcHeight = bitmap.height;

  const ios =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
      (/Macintosh/.test(navigator.userAgent || '') &&
        (navigator.maxTouchPoints ?? 0) > 1));

  // Keep preview within 2048px; on full export keep native resolution on
  // desktop/Android while staying safely under iOS Safari's 16MP OffscreenCanvas cap.
  const maxEdge = halfSize ? 2048 : ios ? 4096 : 16384;
  const longest = Math.max(srcWidth, srcHeight);
  const edgeScale = longest > maxEdge ? maxEdge / longest : 1;
  let width = Math.max(1, Math.round(srcWidth * edgeScale));
  let height = Math.max(1, Math.round(srcHeight * edgeScale));

  if (ios && width * height > 16_000_000) {
    const areaScale = Math.sqrt(16_000_000 / (width * height));
    width = Math.max(1, Math.floor(width * areaScale));
    height = Math.max(1, Math.floor(height * areaScale));
  }

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Could not acquire 2D OffscreenCanvas context');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const imgData = ctx.getImageData(0, 0, width, height);
  canvas.width = 0;
  canvas.height = 0;
  const converted = convertRgba8ToLinearHalf(imgData.data, width, height);

  const cameraModel = exifOverride?.cameraModel ?? '';
  const iso = exifOverride?.iso ?? 0;
  const shutter = exifOverride?.shutter ?? 0;
  const aperture = exifOverride?.aperture ?? 0;
  const focalLength = exifOverride?.focalLength ?? 0;

  const formattedExif = formatExifSummary(
    cameraModel,
    iso,
    shutter,
    aperture,
    focalLength
  );

  const info: RawDecodeInfo = {
    handle: generateUuid(),
    width,
    height,
    cameraModel,
    iso,
    shutter,
    aperture,
    focalLength,
    dynamicRange: 100,
    wbWhiteR: converted.wbWhiteR,
    wbWhiteG: converted.wbWhiteG,
    wbWhiteB: converted.wbWhiteB,
    wbAmbR: converted.wbAmbR,
    wbAmbG: converted.wbAmbG,
    wbAmbB: converted.wbAmbB,
    exifSummary: formattedExif || fileName,
    megapixelsText: formatMegapixels(srcWidth, srcHeight),
    isSrgbSource: true,
  };

  return { width, height, halfBuffer: converted.halfBuffer, info };
}

async function decodeRawEmbeddedPreviewFallback(
  file: Blob,
  fileName: string,
  halfSize: boolean,
  originalError: unknown
): Promise<{
  width: number;
  height: number;
  halfBuffer: Uint16Array;
  info: RawDecodeInfo;
}> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  // 1. Exact Fujifilm .RAF embedded JPEG preview
  const rafPreview = extractFujifilmRafPreview(bytes);
  let jpegBytes: Uint8Array | null = rafPreview?.jpegBytes ?? null;
  const fallbackModel = rafPreview?.cameraModel ?? '';

  // 2. Generic RAW embedded JPEG preview scan (DNG, ARW, CR2, CR3, NEF, ORF, RW2)
  if (!jpegBytes) {
    jpegBytes = extractLargestEmbeddedJpeg(bytes);
  }

  if (!jpegBytes) {
    throw originalError instanceof Error
      ? originalError
      : new Error('Không thể giải mã tệp RAW và không tìm thấy ảnh xem trước nhúng.');
  }

  const exif = parseExifFromJpeg(jpegBytes, fallbackModel);
  const jpegCopy = new Uint8Array(jpegBytes.byteLength);
  jpegCopy.set(jpegBytes);
  const previewBlob = new Blob([jpegCopy], { type: 'image/jpeg' });

  return decodeEmbeddedRawPreview(previewBlob, fileName, halfSize, exif);
}

async function decodeRawWithWasm(
  file: Blob,
  fileName: string,
  halfSize: boolean
): Promise<{
  width: number;
  height: number;
  halfBuffer: Uint16Array;
  info: RawDecodeInfo;
}> {
  const mod = await getWasmModule();
  const ext = getExtension(fileName) || 'raw';
  const vfsPath = `/tmp/nc41_in_${Date.now()}.${ext}`;
  let bytes: Uint8Array | null = new Uint8Array(await file.arrayBuffer());
  mod.FS.writeFile(vfsPath, bytes);
  // Drop JS copy before LibRaw allocates its full-resolution decode buffers
  bytes = null;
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
      isSrgbSource: false,
    };

    return { width, height, halfBuffer, info };
  } catch (err) {
    if (err instanceof WebAssembly.RuntimeError) {
      // A WASM trap can leave Emscripten's stack/global state corrupted;
      // drop the cached instance so the next decode starts clean.
      wasmPromise = null;
    }
    throw err;
  } finally {
    if (handle) {
      try {
        mod._nc41_wasm_destroy(handle);
      } catch {
        // ignore cleanup error after a WASM trap
      }
    }
    try {
      mod._free(pathPtr);
    } catch {
      // ignore cleanup error after a WASM trap
    }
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
    if (!isRawFileName(fileName)) {
      throw new Error(RAW_UNSUPPORTED_MESSAGE);
    }

    let result: {
      width: number;
      height: number;
      halfBuffer: Uint16Array;
      info: RawDecodeInfo;
    };

    if (isJpegFileName(fileName)) {
      const jpegBytes = new Uint8Array(await file.arrayBuffer());
      const exif = parseExifFromJpeg(jpegBytes);
      result = await decodeEmbeddedRawPreview(file, fileName, halfSize, exif);
      console.info(
        `[NC41 RawWorker] ${fileName}: JPEG decoded (${result.width}x${result.height}, isSrgbSource=${result.info.isSrgbSource})`
      );
    } else {
      try {
        result = await decodeRawWithWasm(file, fileName, halfSize);
        console.info(
          `[NC41 RawWorker] ${fileName}: WASM RAW decoded (${result.width}x${result.height}, isSrgbSource=${result.info.isSrgbSource})`
        );
      } catch (wasmErr) {
        console.warn(
          `[NC41 RawWorker] ${fileName}: WASM RAW decode failed, using embedded JPEG fallback:`,
          wasmErr
        );
        // Fallback: extract embedded JPEG preview + EXIF from .RAF / camera RAW
        result = await decodeRawEmbeddedPreviewFallback(
          file,
          fileName,
          halfSize,
          wasmErr
        );
        console.info(
          `[NC41 RawWorker] ${fileName}: embedded JPEG fallback loaded (${result.width}x${result.height}, isSrgbSource=${result.info.isSrgbSource})`
        );
      }
    }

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
