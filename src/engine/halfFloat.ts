const HALF_ONE = 0x3c00;

const srgbToLinearFloat = new Float32Array(256);
const srgbToLinearHalf = new Uint16Array(256);

const floatView = new Float32Array(1);
const int32View = new Int32Array(floatView.buffer);

export function floatToHalf(value: number): number {
  floatView[0] = value;
  const x = int32View[0];
  const sign = (x >> 16) & 0x8000;
  let mantissa = x & 0x007fffff;
  let exp = ((x >> 23) & 0xff) - 127 + 15;

  if (exp <= 0) {
    if (exp < -10) return sign;
    mantissa = (mantissa | 0x00800000) >> (1 - exp);
    return sign | ((mantissa + 0x00001000) >> 13);
  }
  if (exp >= 31) {
    return sign | 0x7c00;
  }
  return sign | (exp << 10) | ((mantissa + 0x00001000) >> 13);
}

for (let i = 0; i < 256; i++) {
  const s = i / 255;
  const lin =
    s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  srgbToLinearFloat[i] = lin;
  srgbToLinearHalf[i] = floatToHalf(lin);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeLuma(r: number, g: number, b: number): [number, number, number] {
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luma > 1e-4) {
    return [r / luma, g / luma, b / luma];
  }
  return [1, 1, 1];
}

export interface StandardImageHalfResult {
  halfBuffer: Uint16Array;
  wbWhiteR: number;
  wbWhiteG: number;
  wbWhiteB: number;
  wbAmbR: number;
  wbAmbG: number;
  wbAmbB: number;
}

/**
 * Converts sRGB RGBA8 pixels into linear RGBA16F + estimates neutral-patch WB gains,
 * mirroring nc41_convert_rgba8_to_half in raw_core.cpp.
 */
export function convertRgba8ToLinearHalf(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): StandardImageHalfResult {
  const pixelCount = width * height;
  const halfBuffer = new Uint16Array(pixelCount * 4);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumW = 0;

  for (let y = 0; y < height; y++) {
    const sampleRow = (y & 3) === 0;
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const idx = (rowOffset + x) * 4;
      const r8 = rgba[idx];
      const g8 = rgba[idx + 1];
      const b8 = rgba[idx + 2];

      halfBuffer[idx] = srgbToLinearHalf[r8];
      halfBuffer[idx + 1] = srgbToLinearHalf[g8];
      halfBuffer[idx + 2] = srgbToLinearHalf[b8];
      halfBuffer[idx + 3] = HALF_ONE;

      if (sampleRow && (x & 3) === 0) {
        const r = srgbToLinearFloat[r8];
        const g = srgbToLinearFloat[g8];
        const b = srgbToLinearFloat[b8];
        const cMax = Math.max(r, g, b);
        const cMin = Math.min(r, g, b);
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (luma > 0.05 && cMax < 0.9) {
          const chroma = cMax > 1e-4 ? (cMax - cMin) / cMax : 1.0;
          if (chroma < 0.38) {
            const neut = 1.0 - chroma / 0.38;
            const w = neut * neut * luma;
            sumR += r * w;
            sumG += g * w;
            sumB += b * w;
            sumW += w;
          }
        }
      }
    }
  }

  let wbWhiteR = 1.0;
  const wbWhiteG = 1.0;
  let wbWhiteB = 1.0;
  let wbAmbR = 1.0;
  const wbAmbG = 1.0;
  let wbAmbB = 1.0;

  if (sumW > 1e-4 && sumR > 1e-5 && sumG > 1e-5 && sumB > 1e-5) {
    const avgR = sumR / sumW;
    const avgG = sumG / sumW;
    const avgB = sumB / sumW;
    const resR = clamp(avgG / avgR, 0.8, 1.18);
    const resB = clamp(avgG / avgB, 0.84, 1.28);
    const patchW = 0.55;
    wbWhiteR = clamp(1.0 * (1.0 - patchW) + resR * patchW, 0.72, 1.25);
    wbWhiteB = clamp(1.0 * (1.0 - patchW) + resB * patchW, 0.78, 1.42);
    const imgWarmth = avgR / avgB;
    const extra = 0.025 * clamp((imgWarmth - 1.0) / 0.25, 0.0, 1.0);
    wbAmbR = 1.0 + extra;
    wbAmbB = 1.0 - extra * 0.85;
  }

  [wbWhiteR, , wbWhiteB] = normalizeLuma(wbWhiteR, wbWhiteG, wbWhiteB);
  [wbAmbR, , wbAmbB] = normalizeLuma(wbAmbR, wbAmbG, wbAmbB);

  return {
    halfBuffer,
    wbWhiteR,
    wbWhiteG,
    wbWhiteB,
    wbAmbR,
    wbAmbG,
    wbAmbB,
  };
}
