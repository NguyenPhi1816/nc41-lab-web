import type { RetouchPatch } from '@/engine/retouchLayer.types';
import { generateUuid } from '@/utils/formatters';
import type { MaskSampleSource } from '@/utils/localMaskRaster';

export interface SpotHealInput {
  /** Normalized target center X in source UV space (0..1) */
  x: number;
  /** Normalized target center Y in source UV space (0..1) */
  y: number;
  /** Normalized brush radius relative to max(width, height) */
  radiusNorm: number;
  /** Optional explicit normalized sample source X (0..1) */
  sourceX?: number;
  /** Optional explicit normalized sample source Y (0..1) */
  sourceY?: number;
  /** Edge softness (0..1), defaults to 0.6 */
  feather?: number;
  /** Blend opacity (0..1), defaults to 1 */
  opacity?: number;
  /** 'heal' matches surrounding skin color; 'clone' copies directly */
  mode?: 'heal' | 'clone';
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/**
 * Computes average RGB color of a thin ring around (cx, cy) from radius rIn..rOut.
 */
function sampleRingMeanRgb(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  rIn: number,
  rOut: number
): { r: number; g: number; b: number; count: number } {
  const minX = Math.max(0, Math.floor(cx - rOut));
  const maxX = Math.min(width - 1, Math.ceil(cx + rOut));
  const minY = Math.max(0, Math.floor(cy - rOut));
  const maxY = Math.min(height - 1, Math.ceil(cy + rOut));
  const rInSq = rIn * rIn;
  const rOutSq = rOut * rOut;

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    const dySq = dy * dy;
    const rowOffset = y * width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dSq = dx * dx + dySq;
      if (dSq < rInSq || dSq > rOutSq) continue;
      const idx = (rowOffset + x) * 4;
      sumR += rgba[idx];
      sumG += rgba[idx + 1];
      sumB += rgba[idx + 2];
      count++;
    }
  }

  if (count === 0) {
    return { r: 0, g: 0, b: 0, count: 0 };
  }
  return {
    r: sumR / count,
    g: sumG / count,
    b: sumB / count,
    count,
  };
}

/**
 * Finds the cleanest nearby skin patch around (tx, ty) by combining
 * low local luminance variance (smooth texture) and color similarity to the
 * target's surrounding ring (avoids hair, eyes, edges, or background).
 */
function findBestHealSource(
  source: MaskSampleSource,
  tx: number,
  ty: number,
  r: number
): { sx: number; sy: number } {
  const { width, height, rgba } = source;
  const targetRing = sampleRingMeanRgb(rgba, width, height, tx, ty, r, r + 3);

  const ringDistances = [Math.max(r * 2.15, 7), Math.max(r * 3.0, 12)];
  const step = Math.max(1, Math.floor(r / 4));
  const rSq = r * r;

  let bestSx = Math.min(width - 1, Math.max(0, Math.round(tx + ringDistances[0])));
  let bestSy = ty;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const dist of ringDistances) {
    const samples = 16;
    for (let i = 0; i < samples; i++) {
      const angle = (i * Math.PI * 2) / samples;
      const cx = Math.round(tx + Math.cos(angle) * dist);
      const cy = Math.round(ty + Math.sin(angle) * dist);
      if (cx - r < 0 || cy - r < 0 || cx + r >= width || cy + r >= height) {
        continue;
      }

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumLum = 0;
      let sumLumSq = 0;
      let count = 0;

      for (let dy = -r; dy <= r; dy += step) {
        const dySq = dy * dy;
        const rowOffset = (cy + dy) * width;
        for (let dx = -r; dx <= r; dx += step) {
          if (dx * dx + dySq > rSq) continue;
          const idx = (rowOffset + cx + dx) * 4;
          const pr = rgba[idx];
          const pg = rgba[idx + 1];
          const pb = rgba[idx + 2];
          const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
          sumR += pr;
          sumG += pg;
          sumB += pb;
          sumLum += lum;
          sumLumSq += lum * lum;
          count++;
        }
      }

      if (count === 0) continue;
      const meanR = sumR / count;
      const meanG = sumG / count;
      const meanB = sumB / count;
      const meanLum = sumLum / count;
      const variance = Math.max(0, sumLumSq / count - meanLum * meanLum);

      const colorDistSq =
        targetRing.count > 0
          ? (meanR - targetRing.r) ** 2 +
            (meanG - targetRing.g) ** 2 +
            (meanB - targetRing.b) ** 2
          : 0;

      // Balance smooth skin texture (variance) with matching surrounding tone
      const score = variance * 1.4 + colorDistSq * 0.65;
      if (score < bestScore) {
        bestScore = score;
        bestSx = cx;
        bestSy = cy;
      }
    }
  }

  return { sx: bestSx, sy: bestSy };
}

/**
 * Generates a tight RGBA8 RetouchPatch for one instant client-side blemish/spot heal.
 * Aligned to source UV space so it composites directly into the WebGL Layer 2 retouch stack.
 */
export function computeSpotHealPatch(
  source: MaskSampleSource,
  input: SpotHealInput
): RetouchPatch | null {
  const { width, height, rgba } = source;
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return null;
  }

  const longest = Math.max(width, height);
  const r = Math.max(3, Math.min(Math.round(longest * 0.18), Math.round(input.radiusNorm * longest)));
  const tx = Math.max(0, Math.min(width - 1, Math.round(input.x * width)));
  const ty = Math.max(0, Math.min(height - 1, Math.round(input.y * height)));

  const feather = Math.max(0.05, Math.min(1, input.feather ?? 0.6));
  const opacity = Math.max(0.05, Math.min(1, input.opacity ?? 1));
  const mode = input.mode ?? 'heal';

  const { sx, sy } =
    input.sourceX !== undefined && input.sourceY !== undefined
      ? {
          sx: Math.max(0, Math.min(width - 1, Math.round(input.sourceX * width))),
          sy: Math.max(0, Math.min(height - 1, Math.round(input.sourceY * height))),
        }
      : findBestHealSource(source, tx, ty, r);

  // Fit a gentle linear RGB color/lighting plane from the outer surround ring
  // so lighting gradients across curved skin blend seamlessly at every edge.
  let shiftR = 0;
  let shiftG = 0;
  let shiftB = 0;
  let slopeRX = 0;
  let slopeRY = 0;
  let slopeGX = 0;
  let slopeGY = 0;
  let slopeBX = 0;
  let slopeBY = 0;

  if (mode === 'heal') {
    const rIn = r + 1;
    const rOut = r + Math.max(5, Math.round(r * 0.35));
    const rInSq = rIn * rIn;
    const rOutSq = rOut * rOut;

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;

    for (let dy = -rOut; dy <= rOut; dy++) {
      const ty2 = ty + dy;
      const sy2 = sy + dy;
      if (ty2 < 0 || ty2 >= height || sy2 < 0 || sy2 >= height) continue;
      const dySq = dy * dy;
      const tRow = ty2 * width;
      const sRow = sy2 * width;
      for (let dx = -rOut; dx <= rOut; dx++) {
        const dSq = dx * dx + dySq;
        if (dSq < rInSq || dSq > rOutSq) continue;
        const tx2 = tx + dx;
        const sx2 = sx + dx;
        if (tx2 < 0 || tx2 >= width || sx2 < 0 || sx2 >= width) continue;
        const ti = (tRow + tx2) * 4;
        const si = (sRow + sx2) * 4;
        sumR += rgba[ti] - rgba[si];
        sumG += rgba[ti + 1] - rgba[si + 1];
        sumB += rgba[ti + 2] - rgba[si + 2];
        count++;
      }
    }

    if (count > 0) {
      const maxShift = 42;
      shiftR = Math.max(-maxShift, Math.min(maxShift, sumR / count));
      shiftG = Math.max(-maxShift, Math.min(maxShift, sumG / count));
      shiftB = Math.max(-maxShift, Math.min(maxShift, sumB / count));

      // Second pass: fit linear X/Y lighting gradient over the ring
      let sumX2 = 0;
      let sumY2 = 0;
      let sumRX = 0;
      let sumRY = 0;
      let sumGX = 0;
      let sumGY = 0;
      let sumBX = 0;
      let sumBY = 0;

      for (let dy = -rOut; dy <= rOut; dy++) {
        const ty2 = ty + dy;
        const sy2 = sy + dy;
        if (ty2 < 0 || ty2 >= height || sy2 < 0 || sy2 >= height) continue;
        const dySq = dy * dy;
        const tRow = ty2 * width;
        const sRow = sy2 * width;
        for (let dx = -rOut; dx <= rOut; dx++) {
          const dSq = dx * dx + dySq;
          if (dSq < rInSq || dSq > rOutSq) continue;
          const tx2 = tx + dx;
          const sx2 = sx + dx;
          if (tx2 < 0 || tx2 >= width || sx2 < 0 || sx2 >= width) continue;
          const ti = (tRow + tx2) * 4;
          const si = (sRow + sx2) * 4;
          const dr = rgba[ti] - rgba[si] - shiftR;
          const dg = rgba[ti + 1] - rgba[si + 1] - shiftG;
          const db = rgba[ti + 2] - rgba[si + 2] - shiftB;
          sumX2 += dx * dx;
          sumY2 += dy * dy;
          sumRX += dr * dx;
          sumRY += dr * dy;
          sumGX += dg * dx;
          sumGY += dg * dy;
          sumBX += db * dx;
          sumBY += db * dy;
        }
      }

      if (sumX2 > 1) {
        slopeRX = sumRX / sumX2;
        slopeGX = sumGX / sumX2;
        slopeBX = sumBX / sumX2;
      }
      if (sumY2 > 1) {
        slopeRY = sumRY / sumY2;
        slopeGY = sumGY / sumY2;
        slopeBY = sumBY / sumY2;
      }
    }
  }

  const x0 = Math.max(0, tx - r);
  const y0 = Math.max(0, ty - r);
  const x1 = Math.min(width, tx + r + 1);
  const y1 = Math.min(height, ty + r + 1);
  const patchW = x1 - x0;
  const patchH = y1 - y0;
  if (patchW <= 0 || patchH <= 0) return null;

  const patchRgba = new Uint8Array(patchW * patchH * 4);
  const innerR = r * (1 - feather);
  const featherSpan = Math.max(1e-4, r - innerR);
  const maxGrad = 20;

  for (let py = 0; py < patchH; py++) {
    const iy = y0 + py;
    const dy = iy - ty;
    const srcY = Math.max(0, Math.min(height - 1, sy + dy));
    const srcRowOffset = srcY * width;
    const patchRowOffset = py * patchW;

    for (let px = 0; px < patchW; px++) {
      const ix = x0 + px;
      const dx = ix - tx;
      const dist = Math.hypot(dx, dy);
      if (dist >= r) continue;

      let alpha = 1;
      if (dist > innerR) {
        const t = (dist - innerR) / featherSpan;
        alpha = 1 - t * t * (3 - 2 * t);
      }
      alpha *= opacity;
      const alphaByte = clampByte(alpha * 255);
      if (alphaByte === 0) continue;

      const srcX = Math.max(0, Math.min(width - 1, sx + dx));
      const si = (srcRowOffset + srcX) * 4;
      const pi = (patchRowOffset + px) * 4;

      const gR = Math.max(-maxGrad, Math.min(maxGrad, slopeRX * dx + slopeRY * dy));
      const gG = Math.max(-maxGrad, Math.min(maxGrad, slopeGX * dx + slopeGY * dy));
      const gB = Math.max(-maxGrad, Math.min(maxGrad, slopeBX * dx + slopeBY * dy));

      patchRgba[pi] = clampByte(rgba[si] + shiftR + gR);
      patchRgba[pi + 1] = clampByte(rgba[si + 1] + shiftG + gG);
      patchRgba[pi + 2] = clampByte(rgba[si + 2] + shiftB + gB);
      patchRgba[pi + 3] = alphaByte;
    }
  }

  return {
    id: generateUuid(),
    x: x0,
    y: y0,
    width: patchW,
    height: patchH,
    imageWidth: width,
    imageHeight: height,
    rgba: patchRgba,
  };
}

export interface FrequencySeparationStrokeInput {
  /** Brush stroke points in normalized source UV space (0..1) */
  points: Array<{ x: number; y: number }>;
  /** Normalized brush radius relative to max(width, height) */
  radiusNorm: number;
  /** Skin tone evening strength (0..1), defaults to 0.6 */
  strength?: number;
  /** Real fine pore / texture preservation (0..1), defaults to 0.85 */
  texturePreserve?: number;
}

/**
 * Fast separable edge-preserving (range-weighted) blur on a small RGB float crop.
 * Smooths blotchy redness & dark post-acne marks without bleeding across jawline,
 * lips, eyes, or clothing edges.
 */
function edgePreservingSeparableBlur(
  src: Float32Array,
  w: number,
  h: number,
  radius: number,
  sigmaColor: number
): Float32Array {
  const tmp = new Float32Array(w * h * 3);
  const out = new Float32Array(w * h * 3);
  const invTwoSigmaSpaceSq = 1 / Math.max(1, 2 * (radius * 0.55) * (radius * 0.55));
  const invTwoSigmaColorSq = 1 / Math.max(1, 2 * sigmaColor * sigmaColor);

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const rowBase = y * w;
    for (let x = 0; x < w; x++) {
      const ci = (rowBase + x) * 3;
      const cr = src[ci];
      const cg = src[ci + 1];
      const cb = src[ci + 2];

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      const xMin = Math.max(0, x - radius);
      const xMax = Math.min(w - 1, x + radius);
      for (let nx = xMin; nx <= xMax; nx++) {
        const dx = nx - x;
        const ni = (rowBase + nx) * 3;
        const dr = src[ni] - cr;
        const dg = src[ni + 1] - cg;
        const db = src[ni + 2] - cb;
        const colorDistSq = (dr * dr + dg * dg + db * db) * 0.333333;
        const weight = Math.exp(
          -(dx * dx) * invTwoSigmaSpaceSq - colorDistSq * invTwoSigmaColorSq
        );
        sumR += src[ni] * weight;
        sumG += src[ni + 1] * weight;
        sumB += src[ni + 2] * weight;
        sumW += weight;
      }

      const invW = sumW > 1e-6 ? 1 / sumW : 1;
      tmp[ci] = sumR * invW;
      tmp[ci + 1] = sumG * invW;
      tmp[ci + 2] = sumB * invW;
    }
  }

  // Vertical pass
  for (let y = 0; y < h; y++) {
    const yMin = Math.max(0, y - radius);
    const yMax = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const ci = (y * w + x) * 3;
      const cr = tmp[ci];
      const cg = tmp[ci + 1];
      const cb = tmp[ci + 2];

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      for (let ny = yMin; ny <= yMax; ny++) {
        const dy = ny - y;
        const ni = (ny * w + x) * 3;
        const dr = tmp[ni] - cr;
        const dg = tmp[ni + 1] - cg;
        const db = tmp[ni + 2] - cb;
        const colorDistSq = (dr * dr + dg * dg + db * db) * 0.333333;
        const weight = Math.exp(
          -(dy * dy) * invTwoSigmaSpaceSq - colorDistSq * invTwoSigmaColorSq
        );
        sumR += tmp[ni] * weight;
        sumG += tmp[ni + 1] * weight;
        sumB += tmp[ni + 2] * weight;
        sumW += weight;
      }

      const invW = sumW > 1e-6 ? 1 / sumW : 1;
      out[ci] = sumR * invW;
      out[ci + 1] = sumG * invW;
      out[ci + 2] = sumB * invW;
    }
  }

  return out;
}

/**
 * Fast 3x3 / 5x5 separable Gaussian blur used to extract ultra-fine High Frequency
 * pore texture (radius 2px) without letting larger acne blotches leak back in.
 */
function fineGaussianBlurRgb(
  src: Float32Array,
  w: number,
  h: number
): Float32Array {
  const weights = [0.06136, 0.24477, 0.38774, 0.24477, 0.06136];
  const tmp = new Float32Array(w * h * 3);
  const out = new Float32Array(w * h * 3);

  for (let y = 0; y < h; y++) {
    const rowBase = y * w;
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = -2; k <= 2; k++) {
        const nx = Math.max(0, Math.min(w - 1, x + k));
        const ni = (rowBase + nx) * 3;
        const wt = weights[k + 2];
        r += src[ni] * wt;
        g += src[ni + 1] * wt;
        b += src[ni + 2] * wt;
      }
      const ci = (rowBase + x) * 3;
      tmp[ci] = r;
      tmp[ci + 1] = g;
      tmp[ci + 2] = b;
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = -2; k <= 2; k++) {
        const ny = Math.max(0, Math.min(h - 1, y + k));
        const ni = (ny * w + x) * 3;
        const wt = weights[k + 2];
        r += tmp[ni] * wt;
        g += tmp[ni + 1] * wt;
        b += tmp[ni + 2] * wt;
      }
      const ci = (y * w + x) * 3;
      out[ci] = r;
      out[ci + 1] = g;
      out[ci + 2] = b;
    }
  }

  return out;
}

/**
 * Generates a tight RGBA8 RetouchPatch for a Photoshop-style Frequency Separation
 * brush stroke: evens out skin tone & post-acne blotches in the Low Frequency layer
 * while preserving real fine pores & film texture from the High Frequency layer.
 */
export function computeFrequencySeparationStrokePatch(
  source: MaskSampleSource,
  input: FrequencySeparationStrokeInput
): RetouchPatch | null {
  const { width, height, rgba } = source;
  if (
    width <= 0 ||
    height <= 0 ||
    rgba.length < width * height * 4 ||
    input.points.length === 0
  ) {
    return null;
  }

  const longest = Math.max(width, height);
  const brushR = Math.max(
    4,
    Math.min(Math.round(longest * 0.14), Math.round(input.radiusNorm * longest))
  );
  const strength = Math.max(0.05, Math.min(1, input.strength ?? 0.6));
  const texturePreserve = Math.max(
    0,
    Math.min(1, input.texturePreserve ?? 0.85)
  );

  // Convert stroke points to pixel coordinates & compute tight bounding box
  let minPxX = Number.POSITIVE_INFINITY;
  let minPxY = Number.POSITIVE_INFINITY;
  let maxPxX = Number.NEGATIVE_INFINITY;
  let maxPxY = Number.NEGATIVE_INFINITY;

  const pxPts = input.points.map((pt) => {
    const px = pt.x * width;
    const py = pt.y * height;
    if (px < minPxX) minPxX = px;
    if (py < minPxY) minPxY = py;
    if (px > maxPxX) maxPxX = px;
    if (py > maxPxY) maxPxY = py;
    return { x: px, y: py };
  });

  const patchX0 = Math.max(0, Math.floor(minPxX - brushR - 2));
  const patchY0 = Math.max(0, Math.floor(minPxY - brushR - 2));
  const patchX1 = Math.min(width, Math.ceil(maxPxX + brushR + 2));
  const patchY1 = Math.min(height, Math.ceil(maxPxY + brushR + 2));
  const patchW = patchX1 - patchX0;
  const patchH = patchY1 - patchY0;
  if (patchW <= 0 || patchH <= 0) return null;

  // Blur radius scales naturally with brush size (4..18px)
  const blurR = Math.max(5, Math.min(18, Math.round(brushR * 0.55)));
  const pad = blurR + 2;
  const roiX0 = Math.max(0, patchX0 - pad);
  const roiY0 = Math.max(0, patchY0 - pad);
  const roiX1 = Math.min(width, patchX1 + pad);
  const roiY1 = Math.min(height, patchY1 + pad);
  const roiW = roiX1 - roiX0;
  const roiH = roiY1 - roiY0;

  // Extract RGB float32 ROI
  const roiRgb = new Float32Array(roiW * roiH * 3);
  for (let y = 0; y < roiH; y++) {
    const srcRow = (roiY0 + y) * width + roiX0;
    const dstRow = y * roiW;
    for (let x = 0; x < roiW; x++) {
      const si = (srcRow + x) * 4;
      const di = (dstRow + x) * 3;
      roiRgb[di] = rgba[si];
      roiRgb[di + 1] = rgba[si + 1];
      roiRgb[di + 2] = rgba[si + 2];
    }
  }

  // 1. Edge-preserving Low Frequency (evens skin color & blotches, keeps jawline/lips sharp)
  const sigmaColor = 26 + 34 * strength;
  const lowFreq = edgePreservingSeparableBlur(
    roiRgb,
    roiW,
    roiH,
    blurR,
    sigmaColor
  );

  // 2. Ultra-fine High Frequency (real pores & film grain only)
  const fineBase = fineGaussianBlurRgb(roiRgb, roiW, roiH);

  // 3. Rasterize soft brush stroke mask inside patch bounds
  const strokeAlpha = new Float32Array(patchW * patchH);
  const innerR = brushR * 0.35;
  const featherSpan = Math.max(1e-4, brushR - innerR);
  const rSq = brushR * brushR;

  const stampCircle = (cx: number, cy: number) => {
    const lx0 = Math.max(0, Math.floor(cx - brushR - patchX0));
    const lx1 = Math.min(patchW - 1, Math.ceil(cx + brushR - patchX0));
    const ly0 = Math.max(0, Math.floor(cy - brushR - patchY0));
    const ly1 = Math.min(patchH - 1, Math.ceil(cy + brushR - patchY0));
    for (let py = ly0; py <= ly1; py++) {
      const dy = patchY0 + py - cy;
      const dySq = dy * dy;
      const rowOff = py * patchW;
      for (let px = lx0; px <= lx1; px++) {
        const dx = patchX0 + px - cx;
        const dSq = dx * dx + dySq;
        if (dSq >= rSq) continue;
        const dist = Math.sqrt(dSq);
        let a = 1;
        if (dist > innerR) {
          const t = (dist - innerR) / featherSpan;
          a = 1 - t * t * (3 - 2 * t);
        }
        const idx = rowOff + px;
        if (a > strokeAlpha[idx]) {
          strokeAlpha[idx] = a;
        }
      }
    }
  };

  if (pxPts.length === 1) {
    stampCircle(pxPts[0].x, pxPts[0].y);
  } else {
    const step = Math.max(1.5, brushR * 0.25);
    for (let i = 1; i < pxPts.length; i++) {
      const p0 = pxPts[i - 1];
      const p1 = pxPts[i];
      const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const count = Math.max(1, Math.ceil(dist / step));
      for (let s = 0; s <= count; s++) {
        const u = s / count;
        stampCircle(p0.x + (p1.x - p0.x) * u, p0.y + (p1.y - p0.y) * u);
      }
    }
  }

  // 4. Recombine Low + High Frequency into tight straight-RGBA8 patch
  const patchRgba = new Uint8Array(patchW * patchH * 4);
  const offX = patchX0 - roiX0;
  const offY = patchY0 - roiY0;
  const maxOpacity = Math.min(0.92, 0.25 + strength * 0.67);

  for (let py = 0; py < patchH; py++) {
    const roiRow = (offY + py) * roiW + offX;
    const patchRow = py * patchW;
    for (let px = 0; px < patchW; px++) {
      const maskA = strokeAlpha[patchRow + px];
      if (maskA <= 0.002) continue;

      const alphaByte = clampByte(maskA * maxOpacity * 255);
      if (alphaByte === 0) continue;

      const ri = (roiRow + px) * 3;
      const hiR = roiRgb[ri] - fineBase[ri];
      const hiG = roiRgb[ri + 1] - fineBase[ri + 1];
      const hiB = roiRgb[ri + 2] - fineBase[ri + 2];

      const pi = (patchRow + px) * 4;
      patchRgba[pi] = clampByte(lowFreq[ri] + hiR * texturePreserve);
      patchRgba[pi + 1] = clampByte(lowFreq[ri + 1] + hiG * texturePreserve);
      patchRgba[pi + 2] = clampByte(lowFreq[ri + 2] + hiB * texturePreserve);
      patchRgba[pi + 3] = alphaByte;
    }
  }

  return {
    id: generateUuid(),
    x: patchX0,
    y: patchY0,
    width: patchW,
    height: patchH,
    imageWidth: width,
    imageHeight: height,
    rgba: patchRgba,
  };
}

/**
 * Blends a straight-RGBA patch in-place into a cached MaskSampleSource so
 * consecutive brush strokes never require a slow gl.readPixels() GPU stall.
 */
export function applyPatchToSampleSourceInPlace(
  source: MaskSampleSource,
  patch: RetouchPatch
): void {
  const { width, height, rgba } = source;
  if (width !== patch.imageWidth || height !== patch.imageHeight) return;

  const dstX0 = Math.max(0, patch.x);
  const dstY0 = Math.max(0, patch.y);
  const dstX1 = Math.min(width, patch.x + patch.width);
  const dstY1 = Math.min(height, patch.y + patch.height);

  for (let dy = dstY0; dy < dstY1; dy++) {
    const sy = dy - patch.y;
    const dstRow = dy * width;
    const srcRow = sy * patch.width;
    for (let dx = dstX0; dx < dstX1; dx++) {
      const sx = dx - patch.x;
      const si = (srcRow + sx) * 4;
      const sa = patch.rgba[si + 3] / 255;
      if (sa <= 0) continue;
      const invA = 1 - sa;
      const di = (dstRow + dx) * 4;
      rgba[di] = Math.round(rgba[di] * invA + patch.rgba[si] * sa);
      rgba[di + 1] = Math.round(rgba[di + 1] * invA + patch.rgba[si + 1] * sa);
      rgba[di + 2] = Math.round(rgba[di + 2] * invA + patch.rgba[si + 2] * sa);
    }
  }
}
