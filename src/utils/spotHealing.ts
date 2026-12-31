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
